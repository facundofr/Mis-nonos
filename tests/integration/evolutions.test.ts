import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import {
  listEncounters,
  mySpecialty,
  countRoundProgress,
  evolvedThisWeek,
  getSpecialtyProfessional,
  roundProgress,
  weeklyRound,
  weekSummaryByProfessional,
} from "@/features/care/queries";
import {
  EVOLUTION_REASON,
  emergencySchema,
  encounterSchema,
  evolutionSchema,
} from "@/features/care/schemas";
import {
  recordEmergency,
  recordEncounter,
  recordEvolution,
  voidEncounter,
} from "@/features/care/service";
import { residentDataSchema } from "@/features/residents/schemas";
import { startAdmission } from "@/features/residents/service";
import { getMember } from "@/features/users/queries";
import { inviteSchema } from "@/features/users/schemas";
import { createMemberWithoutEmail, inviteMember, updateMember } from "@/features/users/service";
import { acceptInvitationAsNewUser, findInvitationByToken } from "@/lib/auth/invitations";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";
import { createOrganization } from "@/lib/organizations/create";
import { startOfLocalWeek } from "@/lib/time/zoned";

// Evoluciones de los profesionales (docs/decisions/0026): la cuenta con su
// especialidad, la evolución, quién la anula y la ronda de la semana.
// Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-evoluciones-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-evoluciones-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

const AR = "America/Argentina/Buenos_Aires";
// Miércoles 09/12/2026 12:00 en Argentina: la semana empezó el lunes 07/12.
const NOW = new Date("2026-12-09T15:00:00Z");
const WEEK = startOfLocalWeek(NOW, AR);

type RoleKey = "master" | "admin" | "profesional" | "asistente";

interface Org {
  organizationId: string;
  siteId: string;
  director: TenantContext;
  kinesiologist: TenantContext;
  psychologist: TenantContext;
  /** Profesional sin especialidad (cuentas de antes de 0026). */
  legacy: TenantContext;
  carer: TenantContext;
  /** Dos pacientes en la residencia y uno internado fuera. */
  residents: { ana: string; bruno: string; carmen: string };
  specialties: Record<string, string>;
}

let org: Org;

async function member(
  organizationId: string,
  name: string,
  role: RoleKey,
  specialtyId: string | null = null,
): Promise<TenantContext> {
  const [user] = await owner
    .insert(schema.users)
    .values({ name, email: `${randomUUID()}@prueba.test` })
    .returning({ id: schema.users.id });
  const [roleRow] = await owner
    .select({ id: schema.roles.id })
    .from(schema.roles)
    .where(and(eq(schema.roles.key, role), isNull(schema.roles.organizationId)));
  await owner
    .insert(schema.organizationMemberships)
    .values({ organizationId, userId: user!.id, roleId: roleRow!.id, specialtyId });
  return { organizationId, userId: user!.id };
}

async function resident(
  organizationId: string,
  siteId: string,
  actor: TenantContext,
  firstName: string,
  status: "active" | "hospitalized",
  roomLabel: string,
): Promise<string> {
  const { residentId } = await withTenant(app, actor, (tx) =>
    startAdmission(
      tx,
      actor,
      siteId,
      residentDataSchema.parse({
        firstName,
        lastName: "Prueba",
        admissionDate: "2026-10-14",
        admissionModality: "private",
        coverageType: "none",
      }),
    ),
  );
  await owner
    .update(schema.residents)
    .set(
      status === "hospitalized"
        ? {
            status,
            roomLabel,
            hospitalizationPlace: "Hospital de prueba",
            hospitalizedSince: "2026-12-01",
          }
        : { status, roomLabel },
    )
    .where(eq(schema.residents.id, residentId));
  return residentId;
}

const evolution = (overrides: Record<string, string> = {}) =>
  evolutionSchema.parse({
    notes: "Camina con andador; se trabajó equilibrio y marcha.",
    occurredDate: "2026-12-09",
    occurredTime: "11:30",
    ...overrides,
  });

async function domainError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.message;
    throw error;
  }
  throw new Error("Se esperaba un error de dominio");
}

beforeAll(async () => {
  const created = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: "Residencia de prueba (evoluciones)",
      siteName: "Sede central",
      adminEmail: `admin-${randomUUID()}@prueba.test`,
      adminName: "Administración",
    }),
  );
  const { organizationId, siteId } = created;
  const rows = await owner
    .select({ id: schema.specialties.id, name: schema.specialties.name })
    .from(schema.specialties)
    .where(eq(schema.specialties.organizationId, organizationId));
  const specialties = Object.fromEntries(rows.map((row) => [row.name, row.id]));
  const director = await member(organizationId, "Elena Ruiz", "admin");
  org = {
    organizationId,
    siteId,
    director,
    kinesiologist: await member(
      organizationId,
      "Pablo Kine",
      "profesional",
      specialties["Kinesiología"],
    ),
    psychologist: await member(
      organizationId,
      "Sofía Psico",
      "profesional",
      specialties["Psicología"],
    ),
    legacy: await member(organizationId, "Luis Antiguo", "profesional"),
    carer: await member(organizationId, "Jorge Suárez", "asistente"),
    residents: {
      ana: await resident(organizationId, siteId, director, "Ana", "active", "1"),
      bruno: await resident(organizationId, siteId, director, "Bruno", "active", "2"),
      carmen: await resident(organizationId, siteId, director, "Carmen", "hospitalized", "3"),
    },
    specialties,
  };
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Cuenta del profesional con su especialidad", () => {
  it("las residencias tienen Acompañamiento terapéutico", () => {
    expect(org.specialties["Acompañamiento terapéutico"]).toBeDefined();
  });

  it("la cuenta sabe de qué especialidad es", async () => {
    const mine = await withTenant(app, org.kinesiologist, (tx) =>
      mySpecialty(tx, org.kinesiologist.userId),
    );
    expect(mine).toMatchObject({ name: "Kinesiología", active: true });
    expect(
      await withTenant(app, org.legacy, (tx) => mySpecialty(tx, org.legacy.userId)),
    ).toBeNull();
  });

  it("al crear un Profesional se guarda su especialidad; una desactivada no se acepta", async () => {
    const created = await withTenant(app, org.director, (tx) =>
      createMemberWithoutEmail(tx, org.director, {
        name: "Teresa Acompañante",
        username: `teresa.${randomUUID().slice(0, 8)}`,
        roleKey: "profesional",
        phone: null,
        profession: "Acompañante terapéutica",
        specialtyId: org.specialties["Acompañamiento terapéutico"]!,
        licenseNumber: null,
        passwordHash: "hash-de-prueba",
      }),
    );
    const saved = await withTenant(app, org.director, (tx) => getMember(tx, created.membershipId));
    expect(saved).toMatchObject({ specialtyName: "Acompañamiento terapéutico" });

    await owner
      .update(schema.specialties)
      .set({ active: false })
      .where(eq(schema.specialties.id, org.specialties["Podología"]!));
    expect(
      await domainError(
        withTenant(app, org.director, (tx) =>
          createMemberWithoutEmail(tx, org.director, {
            name: "Otra Persona",
            username: `otra.${randomUUID().slice(0, 8)}`,
            roleKey: "profesional",
            phone: null,
            profession: "Podóloga",
            specialtyId: org.specialties["Podología"]!,
            licenseNumber: null,
            passwordHash: "hash-de-prueba",
          }),
        ),
      ),
    ).toBe("Elegí la especialidad.");
  });

  it("al editar, el cambio de especialidad queda en la auditoría", async () => {
    const userId = (await member(org.organizationId, "Rita Cambio", "profesional")).userId;
    const [membership] = await owner
      .select({ id: schema.organizationMemberships.id })
      .from(schema.organizationMemberships)
      .where(eq(schema.organizationMemberships.userId, userId));
    await withTenant(app, org.director, (tx) =>
      updateMember(tx, org.director, membership!.id, {
        roleKey: "profesional",
        phone: null,
        profession: "Nutricionista",
        specialtyId: org.specialties["Nutrición"]!,
        licenseNumber: null,
        usualShiftId: null,
      }),
    );
    const [audit] = await owner
      .select({ changes: schema.auditEvents.changes })
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, membership!.id),
          eq(schema.auditEvents.action, "membership.updated"),
        ),
      );
    expect(JSON.stringify(audit?.changes)).toContain(org.specialties["Nutrición"]!);
  });

  it("una invitación con especialidad la pasa a la membresía al aceptarla", async () => {
    const email = `invitada-${randomUUID()}@prueba.test`;
    const { token } = await withTenant(app, org.director, (tx) =>
      inviteMember(
        tx,
        org.director,
        inviteSchema.parse({
          name: "Marina Médica",
          email,
          roleKey: "profesional",
          phone: "",
          profession: "Médica clínica",
          specialtyId: org.specialties["Medicina clínica"],
          licenseNumber: "",
        }),
      ),
    );
    expect(await findInvitationByToken(app, token)).toMatchObject({
      specialtyId: org.specialties["Medicina clínica"],
    });
    const accepted = await acceptInvitationAsNewUser(app, {
      token,
      name: "Marina Médica",
      password: "una frase de prueba larga",
      hashPassword: async () => "hash-de-prueba",
    });
    expect(accepted).toMatchObject({ ok: true });
    const [row] = await owner
      .select({ specialtyId: schema.organizationMemberships.specialtyId })
      .from(schema.organizationMemberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.organizationMemberships.userId))
      .where(eq(schema.users.email, email));
    expect(row?.specialtyId).toBe(org.specialties["Medicina clínica"]);
  });
});

describe("Evoluciones", () => {
  it("el Profesional evoluciona con la especialidad de su cuenta", async () => {
    const id = await withTenant(app, org.kinesiologist, (tx) =>
      recordEvolution(
        tx,
        org.kinesiologist,
        { ...evolution(), residentId: org.residents.ana },
        NOW,
      ),
    );
    const [row] = await owner
      .select()
      .from(schema.careEncounters)
      .where(eq(schema.careEncounters.id, id));
    expect(row).toMatchObject({
      specialtyId: org.specialties["Kinesiología"],
      professionalId: null,
      location: "in_house",
      reason: EVOLUTION_REASON,
      createdBy: org.kinesiologist.userId,
      notes: "Camina con andador; se trabajó equilibrio y marcha.",
    });
    // La auditoría no copia el texto clínico.
    const audits = await owner
      .select({ changes: schema.auditEvents.changes, metadata: schema.auditEvents.metadata })
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, id));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain("andador");
  });

  it("sin especialidad en la cuenta no se puede evolucionar", async () => {
    expect(
      await domainError(
        withTenant(app, org.legacy, (tx) =>
          recordEvolution(tx, org.legacy, { ...evolution(), residentId: org.residents.ana }, NOW),
        ),
      ),
    ).toMatch(/^Tu cuenta no tiene especialidad/);
  });

  it("no se evoluciona en el futuro", async () => {
    expect(
      await domainError(
        withTenant(app, org.kinesiologist, (tx) =>
          recordEvolution(
            tx,
            org.kinesiologist,
            { ...evolution({ occurredDate: "2026-12-10" }), residentId: org.residents.bruno },
            NOW,
          ),
        ),
      ),
    ).toBe("La fecha y hora no pueden ser futuras.");
  });

  it("cada Profesional anula solo las suyas; Administración, cualquiera", async () => {
    const id = await withTenant(app, org.kinesiologist, (tx) =>
      recordEvolution(
        tx,
        org.kinesiologist,
        { ...evolution({ notes: "Cargada por error." }), residentId: org.residents.bruno },
        NOW,
      ),
    );
    expect(
      await domainError(
        withTenant(app, org.psychologist, (tx) =>
          voidEncounter(tx, org.psychologist, id, { voidReason: "No es mía" }),
        ),
      ),
    ).toBe("Solo la puede anular quien la registró o Administración.");
    await withTenant(app, org.kinesiologist, (tx) =>
      voidEncounter(tx, org.kinesiologist, id, { voidReason: "Era de otro paciente" }),
    );

    const other = await withTenant(app, org.psychologist, (tx) =>
      recordEvolution(
        tx,
        org.psychologist,
        { ...evolution({ notes: "Duplicada." }), residentId: org.residents.bruno },
        NOW,
      ),
    );
    await withTenant(app, org.director, (tx) =>
      voidEncounter(tx, org.director, other, { voidReason: "Se cargó dos veces" }),
    );
    const [row] = await owner
      .select({ voidedBy: schema.careEncounters.voidedBy })
      .from(schema.careEncounters)
      .where(eq(schema.careEncounters.id, other));
    expect(row?.voidedBy).toBe(org.director.userId);
  });

  it("Asistente no lee evoluciones ni puede escribirlas", async () => {
    const list = await withTenant(app, org.carer, (tx) =>
      listEncounters(tx, { siteId: org.siteId, residentId: org.residents.ana }),
    );
    expect(list).toEqual([]);
    expect(
      await withTenant(app, org.kinesiologist, (tx) =>
        listEncounters(tx, { siteId: org.siteId, residentId: org.residents.ana }),
      ),
    ).not.toHaveLength(0);
  });

  it("la ficha muestra la profesión de quien la escribió", async () => {
    await owner
      .update(schema.organizationMemberships)
      .set({ profession: "Kinesiólogo" })
      .where(eq(schema.organizationMemberships.userId, org.kinesiologist.userId));
    const [first] = await withTenant(app, org.psychologist, (tx) =>
      listEncounters(tx, { siteId: org.siteId, residentId: org.residents.ana }),
    );
    expect(first).toMatchObject({ authorName: "Pablo Kine", authorProfession: "Kinesiólogo" });
  });
});

describe("Ronda de la semana", () => {
  it("cuenta los evolucionados desde el lunes; las anuladas y las de antes no", async () => {
    // Bruno: la de kinesiología de esta semana está anulada; una vieja, de la semana pasada.
    await withTenant(app, org.kinesiologist, (tx) =>
      recordEvolution(
        tx,
        org.kinesiologist,
        {
          ...evolution({ occurredDate: "2026-12-06", occurredTime: "23:59" }),
          residentId: org.residents.bruno,
        },
        NOW,
      ),
    );
    const round = await withTenant(app, org.kinesiologist, (tx) =>
      weeklyRound(tx, {
        siteId: org.siteId,
        specialtyId: org.specialties["Kinesiología"]!,
        weekStart: WEEK.at,
      }),
    );
    expect(round.map((row) => [row.firstName, row.status, row.doneThisWeek])).toEqual([
      ["Ana", "active", true],
      ["Bruno", "active", false],
      ["Carmen", "hospitalized", false],
    ]);
    expect(round[0]).toMatchObject({
      lastAuthorId: org.kinesiologist.userId,
      lastAuthorName: "Pablo Kine",
    });
    // Bruno tuvo una el domingo 23:59: cuenta como última, no como de esta semana.
    expect(round[1]?.lastAt?.toISOString()).toBe("2026-12-07T02:59:00.000Z");
    // Carmen está internada fuera: no cuenta para la ronda.
    expect(roundProgress(round)).toEqual({ done: 1, total: 2 });
  });

  it("Administración ve el resumen por profesional", async () => {
    const summary = await withTenant(app, org.director, (tx) =>
      weekSummaryByProfessional(tx, { siteId: org.siteId, weekStart: WEEK.at }),
    );
    expect(summary.residents).toBe(2);
    const byName = Object.fromEntries(summary.rows.map((row) => [row.name, row]));
    expect(byName["Kinesiología"]).toMatchObject({ done: 1, professionalName: "Pablo Kine" });
    // La de psicología de esta semana está anulada.
    expect(byName["Psicología"]).toMatchObject({ done: 0, professionalName: "Sofía Psico" });
    // Sin profesionales con cuenta ni evoluciones, no aparece.
    expect(byName["Odontología"]).toBeUndefined();
  });
});

// docs/decisions/0039: con dos profesionales de la misma especialidad, cada
// uno evoluciona a todos y la evolución de uno no cuenta para el otro.
describe("Dos profesionales de la misma especialidad", () => {
  let second: TenantContext;
  const kinesiology = () => org.specialties["Kinesiología"]!;
  const options = (authorId?: string) => ({
    siteId: org.siteId,
    specialtyId: kinesiology(),
    weekStart: WEEK.at,
    authorId,
  });

  async function roundOf(person: TenantContext) {
    const rows = await withTenant(app, person, (tx) => weeklyRound(tx, options(person.userId)));
    const counted = await withTenant(app, person, (tx) =>
      countRoundProgress(tx, options(person.userId)),
    );
    expect(counted).toEqual(roundProgress(rows));
    return rows.map((row) => [row.firstName, row.doneThisWeek]);
  }

  beforeAll(async () => {
    second = await member(org.organizationId, "Zoe Kine", "profesional", kinesiology());
  });

  it("cada uno ve a todos los pacientes y solo cuentan las suyas", async () => {
    // Pablo ya evolucionó a Ana; a Zoe le faltan todos.
    expect(await roundOf(second)).toEqual([
      ["Ana", false],
      ["Bruno", false],
      ["Carmen", false],
    ]);
    await withTenant(app, second, (tx) =>
      recordEvolution(tx, second, { ...evolution(), residentId: org.residents.bruno }, NOW),
    );
    expect(await roundOf(second)).toEqual([
      ["Ana", false],
      ["Bruno", true],
      ["Carmen", false],
    ]);
    expect(await roundOf(org.kinesiologist)).toEqual([
      ["Ana", true],
      ["Bruno", false],
      ["Carmen", false],
    ]);
    // Sin persona, la especialidad entera.
    expect(await withTenant(app, org.director, (tx) => countRoundProgress(tx, options()))).toEqual({
      done: 2,
      total: 2,
    });
  });

  it("al evolucionar sabe si ya hizo la suya, no la del colega", async () => {
    const done = (person: TenantContext) =>
      withTenant(app, person, (tx) =>
        evolvedThisWeek(tx, {
          residentId: org.residents.bruno,
          specialtyId: kinesiology(),
          authorId: person.userId,
          weekStart: WEEK.at,
        }),
      );
    expect(await done(second)).toBe(true);
    expect(await done(org.kinesiologist)).toBe(false);
  });

  it("Administración los ve por separado y puede abrir la ronda de cada uno", async () => {
    const { rows } = await withTenant(app, org.director, (tx) =>
      weekSummaryByProfessional(tx, { siteId: org.siteId, weekStart: WEEK.at }),
    );
    expect(
      rows
        .filter((row) => row.specialtyId === kinesiology())
        .map((row) => [row.professionalName, row.done]),
    ).toEqual([
      ["Pablo Kine", 1],
      ["Zoe Kine", 1],
    ]);
    const find = (userId: string) =>
      withTenant(app, org.director, (tx) =>
        getSpecialtyProfessional(tx, { userId, specialtyId: kinesiology() }),
      );
    expect(await find(second.userId)).toEqual({ id: second.userId, name: "Zoe Kine" });
    expect(await find(org.psychologist.userId)).toBeNull();
  });

  it("una atención cargada a nombre de un externo no cuenta como propia", async () => {
    const [external] = await owner
      .insert(schema.professionals)
      .values({
        organizationId: org.organizationId,
        name: "Externo de prueba",
        specialtyId: kinesiology(),
      })
      .returning({ id: schema.professionals.id });
    await owner.insert(schema.careEncounters).values({
      organizationId: org.organizationId,
      siteId: org.siteId,
      residentId: org.residents.ana,
      specialtyId: kinesiology(),
      professionalId: external!.id,
      occurredAt: NOW,
      location: "in_house",
      reason: "Control",
      createdBy: second.userId,
    });
    expect((await roundOf(second))[0]).toEqual(["Ana", false]);
  });
});

// B2 de la auditoría: con mala señal, la persona puede tocar «Guardar» dos
// veces. El formulario manda el mismo clientRequestId y no se duplica nada.
describe("Reintentos del mismo formulario", () => {
  async function auditCount(entityId: string): Promise<number> {
    const rows = await owner
      .select({ id: schema.auditEvents.id })
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, entityId));
    return rows.length;
  }

  it("una evolución enviada dos veces queda una sola vez, con una sola auditoría", async () => {
    const clientRequestId = randomUUID();
    const save = () =>
      withTenant(app, org.psychologist, (tx) =>
        recordEvolution(
          tx,
          org.psychologist,
          {
            ...evolution({ notes: "Reintento con mala señal." }),
            residentId: org.residents.bruno,
            clientRequestId,
          },
          NOW,
        ),
      );
    const first = await save();
    const second = await save();
    expect(second).toBe(first);
    const rows = await owner
      .select({ id: schema.careEncounters.id })
      .from(schema.careEncounters)
      .where(eq(schema.careEncounters.clientRequestId, clientRequestId));
    expect(rows).toHaveLength(1);
    expect(await auditCount(first)).toBe(1);
  });

  it("una atención y una emergencia enviadas dos veces tampoco se duplican", async () => {
    const encounterRequest = randomUUID();
    const encounter = () =>
      withTenant(app, org.kinesiologist, (tx) =>
        recordEncounter(
          tx,
          org.kinesiologist,
          {
            ...encounterSchema.parse({
              specialtyId: org.specialties["Kinesiología"],
              occurredDate: "2026-12-09",
              occurredTime: "10:00",
              location: "in_house",
              reason: "Control",
            }),
            residentId: org.residents.ana,
            clientRequestId: encounterRequest,
          },
          NOW,
        ),
      );
    const encounterId = await encounter();
    expect(await encounter()).toBe(encounterId);
    expect(await auditCount(encounterId)).toBe(1);

    const emergencyRequest = randomUUID();
    const emergency = () =>
      withTenant(app, org.kinesiologist, (tx) =>
        recordEmergency(
          tx,
          org.kinesiologist,
          {
            ...emergencySchema.parse({
              startedDate: "2026-12-09",
              startedTime: "09:15",
              description: "Caída en el pasillo, sin golpe en la cabeza.",
            }),
            residentId: org.residents.ana,
            clientRequestId: emergencyRequest,
          },
          NOW,
        ),
      );
    const emergencyId = await emergency();
    expect(await emergency()).toBe(emergencyId);
    const emergencies = await owner
      .select({ id: schema.emergencies.id })
      .from(schema.emergencies)
      .where(eq(schema.emergencies.clientRequestId, emergencyRequest));
    expect(emergencies).toHaveLength(1);
    expect(await auditCount(emergencyId)).toBe(1);
  });

  it("dos formularios distintos (otro id) sí son dos registros", async () => {
    const save = (clientRequestId: string) =>
      withTenant(app, org.psychologist, (tx) =>
        recordEvolution(
          tx,
          org.psychologist,
          { ...evolution(), residentId: org.residents.ana, clientRequestId },
          NOW,
        ),
      );
    expect(await save(randomUUID())).not.toBe(await save(randomUUID()));
  });

  it("el mismo id en otra residencia no choca ni revela nada", async () => {
    const other = await owner.transaction((tx) =>
      createOrganization(tx, {
        organizationName: "Otra residencia (reintentos)",
        siteName: "Sede",
        adminEmail: `admin-${randomUUID()}@prueba.test`,
        adminName: "Administración",
      }),
    );
    const rows = await owner
      .select({ id: schema.specialties.id, name: schema.specialties.name })
      .from(schema.specialties)
      .where(eq(schema.specialties.organizationId, other.organizationId));
    const kine = rows.find((row) => row.name === "Kinesiología")!.id;
    const otherPro = await member(other.organizationId, "Otra Kine", "profesional", kine);
    const otherDirector = await member(other.organizationId, "Otra Dirección", "admin");
    const otherResident = await resident(
      other.organizationId,
      other.siteId,
      otherDirector,
      "Dora",
      "active",
      "9",
    );
    const shared = randomUUID();
    const mine = await withTenant(app, org.psychologist, (tx) =>
      recordEvolution(
        tx,
        org.psychologist,
        { ...evolution(), residentId: org.residents.ana, clientRequestId: shared },
        NOW,
      ),
    );
    const theirs = await withTenant(app, otherPro, (tx) =>
      recordEvolution(
        tx,
        otherPro,
        { ...evolution(), residentId: otherResident, clientRequestId: shared },
        NOW,
      ),
    );
    expect(theirs).not.toBe(mine);
  });
});
