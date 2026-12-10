import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import { careTeamCandidates, countMyAssignments, listCareTeam } from "@/features/care-team/queries";
import { assignToCareTeam, removeFromCareTeam } from "@/features/care-team/service";
import { countRoundProgress, roundProgress, weeklyRound } from "@/features/care/queries";
import { pendingRoundReminders } from "@/features/care/reminders";
import { createDb, createPool } from "@/lib/db/client";
import { withSystemTenant, withTenant, type TenantContext } from "@/lib/db/tenant";
import { startOfLocalWeek } from "@/lib/time/zoned";

import { domainError, pgErrorCode, resident, setupOrg, type TestOrg } from "./support/fixtures";

// Equipo tratante (B1, docs/decisions/0035): lo arman Master y Administración;
// un Profesional con pacientes asignados ve solo esos en su ronda (y en el
// conteo de Inicio y el recordatorio, que cuentan lo mismo); sin
// asignaciones, a todos. Permisos y RLS entre residencias. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-equipo-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-equipo-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

// Jueves 10/12/2026 10:00 en Argentina.
const NOW = new Date("2026-12-10T13:00:00Z");
const WEEK = startOfLocalWeek(NOW, "America/Argentina/Buenos_Aires").at;

let orgA: TestOrg;
let orgB: TestOrg;
let ana: string;
let beto: string;
let carla: string;
let dora: string;
let egresado: string;
let deB: string;

const assign = (org: TestOrg, residentId: string, person: TenantContext, by = org.admin) =>
  withTenant(app, by, (tx) => assignToCareTeam(tx, by, { residentId, userId: person.userId }));

/** La ronda propia, su cuenta en Inicio y lo que dice el recordatorio, para una persona. */
async function myRound(org: TestOrg, person: TenantContext, specialty: string) {
  const options = {
    siteId: org.siteId,
    specialtyId: org.specialties[specialty]!,
    weekStart: WEEK,
    assignedTo: person.userId,
  };
  const rows = await withTenant(app, person, (tx) => weeklyRound(tx, options));
  const counted = await withTenant(app, person, (tx) => countRoundProgress(tx, options));
  const reminders = await withSystemTenant(app, org.organizationId, (tx) =>
    pendingRoundReminders(tx, NOW),
  );
  const reminder = reminders.find((item) => item.userId === person.userId);
  return {
    names: rows.map((row) => row.firstName).sort(),
    progress: roundProgress(rows),
    counted,
    reminderTotal: reminder?.total ?? null,
  };
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg(owner, "Residencia A (equipo)"),
    setupOrg(owner, "Residencia B (equipo)"),
  ]);
  ana = await resident(owner, orgA, { firstName: "Ana" });
  beto = await resident(owner, orgA, { firstName: "Beto" });
  carla = await resident(owner, orgA, { firstName: "Carla" });
  dora = await resident(owner, orgA, { firstName: "Dora", status: "hospitalized" });
  egresado = await resident(owner, orgA, { firstName: "Ezequiel", status: "discharged" });
  deB = await resident(owner, orgB, { firstName: "Fabiana" });
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Armar el equipo", () => {
  it("Administración suma a un Profesional con su especialidad y queda auditado", async () => {
    const id = await assign(orgA, ana, orgA.kinesiologist);
    const team = await withTenant(app, orgA.psychologist, (tx) => listCareTeam(tx, ana));
    expect(team).toEqual([
      expect.objectContaining({
        id,
        userId: orgA.kinesiologist.userId,
        name: "Pablo Kine",
        specialtyName: "Kinesiología",
      }),
    ]);
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, id));
    expect(audit).toMatchObject({
      action: "care_team.assigned",
      actorUserId: orgA.admin.userId,
      metadata: {
        residentId: ana,
        userId: orgA.kinesiologist.userId,
        specialtyId: orgA.specialties["Kinesiología"],
      },
    });
  });

  it("sumarlo dos veces no duplica ni vuelve a auditar", async () => {
    const [first] = await owner
      .select({ id: schema.careTeam.id })
      .from(schema.careTeam)
      .where(eq(schema.careTeam.residentId, ana));
    expect(await assign(orgA, ana, orgA.kinesiologist, orgA.master)).toBe(first!.id);
    const audits = await owner
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.action, "care_team.assigned"));
    expect(audits.filter((row) => row.entityId === first!.id)).toHaveLength(1);
  });

  it("solo entran Profesionales con especialidad, y a pacientes en cuidado", async () => {
    const candidates = await withTenant(app, orgA.admin, (tx) => careTeamCandidates(tx));
    expect(candidates.map((row) => row.name).sort()).toEqual(["Pablo Kine", "Sofía Psico"]);
    for (const person of [orgA.carer, orgA.admin, orgB.kinesiologist]) {
      expect(await domainError(assign(orgA, beto, person))).toBe(
        "Elegí un Profesional de la residencia con especialidad.",
      );
    }
    expect(await domainError(assign(orgA, egresado, orgA.kinesiologist))).toBe(
      "Ese paciente no está activo: no se le puede armar el equipo.",
    );
  });
});

describe("La ronda del Profesional", () => {
  it("sin asignaciones ve a todos; la ronda, Inicio y el recordatorio cuentan lo mismo", async () => {
    const round = await myRound(orgA, orgA.psychologist, "Psicología");
    expect(round.names).toEqual(["Ana", "Beto", "Carla", "Dora"]);
    expect(round.progress).toEqual({ done: 0, total: 3 });
    expect(round.counted).toEqual(round.progress);
    expect(round.reminderTotal).toBe(3);
    expect(
      await withTenant(app, orgA.psychologist, (tx) =>
        countMyAssignments(tx, { userId: orgA.psychologist.userId, siteId: orgA.siteId }),
      ),
    ).toBe(0);
  });

  it("con asignaciones ve solo a los suyos (también internados fuera)", async () => {
    await assign(orgA, dora, orgA.kinesiologist);
    const round = await myRound(orgA, orgA.kinesiologist, "Kinesiología");
    expect(round.names).toEqual(["Ana", "Dora"]);
    // Dora está internada fuera: se ve, pero no cuenta (como antes).
    expect(round.progress).toEqual({ done: 0, total: 1 });
    expect(round.counted).toEqual(round.progress);
    expect(round.reminderTotal).toBe(1);
    expect(
      await withTenant(app, orgA.kinesiologist, (tx) =>
        countMyAssignments(tx, { userId: orgA.kinesiologist.userId, siteId: orgA.siteId }),
      ),
    ).toBe(2);
    // Administración mirando la especialidad (sin assignedTo) sigue viendo a todos.
    const all = await withTenant(app, orgA.admin, (tx) =>
      weeklyRound(tx, {
        siteId: orgA.siteId,
        specialtyId: orgA.specialties["Kinesiología"]!,
        weekStart: WEEK,
      }),
    );
    expect(all).toHaveLength(4);
  });

  it("una evolución de un paciente asignado cuenta en la ronda y en Inicio", async () => {
    await owner.insert(schema.careEncounters).values({
      organizationId: orgA.organizationId,
      siteId: orgA.siteId,
      residentId: ana,
      specialtyId: orgA.specialties["Kinesiología"]!,
      occurredAt: new Date("2026-12-08T13:00:00Z"),
      reason: "Evolución semanal",
      notes: "Evolución ficticia",
      createdBy: orgA.kinesiologist.userId,
    });
    const round = await myRound(orgA, orgA.kinesiologist, "Kinesiología");
    expect(round.progress).toEqual({ done: 1, total: 1 });
    expect(round.counted).toEqual(round.progress);
    // Ronda completa: el jueves no le llega recordatorio.
    expect(round.reminderTotal).toBeNull();
  });

  it("una asignación a un paciente que ya no está no cuenta: vuelve a ver a todos", async () => {
    await owner.insert(schema.careTeam).values({
      organizationId: orgA.organizationId,
      siteId: orgA.siteId,
      residentId: egresado,
      userId: orgA.psychologist.userId,
      specialtyId: orgA.specialties["Psicología"]!,
      createdBy: orgA.admin.userId,
    });
    const round = await myRound(orgA, orgA.psychologist, "Psicología");
    expect(round.names).toEqual(["Ana", "Beto", "Carla", "Dora"]);
    expect(round.counted).toEqual({ done: 0, total: 3 });
  });

  it("al quitarle todos sus pacientes, vuelve a ver a todos", async () => {
    const team = await owner
      .select({ id: schema.careTeam.id })
      .from(schema.careTeam)
      .where(
        and(eq(schema.careTeam.userId, orgA.kinesiologist.userId), isNull(schema.careTeam.endedAt)),
      );
    for (const row of team) {
      const result = await withTenant(app, orgA.master, (tx) =>
        removeFromCareTeam(tx, orgA.master, row.id),
      );
      expect([ana, dora]).toContain(result.residentId);
    }
    const [removed] = await owner
      .select()
      .from(schema.careTeam)
      .where(eq(schema.careTeam.id, team[0]!.id));
    expect(removed).toMatchObject({ endedBy: orgA.master.userId });
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, team[0]!.id),
          eq(schema.auditEvents.action, "care_team.removed"),
        ),
      );
    expect(audit).toBeTruthy();
    expect(
      await domainError(
        withTenant(app, orgA.master, (tx) => removeFromCareTeam(tx, orgA.master, team[0]!.id)),
      ),
    ).toBe("Esa persona ya no está en el equipo.");
    const round = await myRound(orgA, orgA.kinesiologist, "Kinesiología");
    expect(round.names).toEqual(["Ana", "Beto", "Carla", "Dora"]);
    expect(round.counted).toEqual({ done: 1, total: 3 });
    // Y se puede volver a sumar (una vigente por persona y paciente).
    await assign(orgA, ana, orgA.kinesiologist);
    expect(await withTenant(app, orgA.admin, (tx) => listCareTeam(tx, ana))).toHaveLength(1);
  });
});

describe("Permisos y residencias", () => {
  it("Profesional y Asistente no arman el equipo; Asistente no lo ve", async () => {
    expect(await pgErrorCode(assign(orgA, carla, orgA.psychologist, orgA.kinesiologist))).toBe(
      "42501",
    );
    const [row] = await owner
      .select({ id: schema.careTeam.id })
      .from(schema.careTeam)
      .where(and(eq(schema.careTeam.residentId, ana), isNull(schema.careTeam.endedAt)));
    expect(
      await domainError(
        withTenant(app, orgA.kinesiologist, (tx) =>
          removeFromCareTeam(tx, orgA.kinesiologist, row!.id),
        ),
      ),
    ).toBe("Esa persona ya no está en el equipo.");
    expect(await withTenant(app, orgA.carer, (tx) => listCareTeam(tx, ana))).toEqual([]);
    // Asistente ni siquiera ve las especialidades (care.read): no llega a guardar nada.
    expect(await domainError(assign(orgA, carla, orgA.psychologist, orgA.carer))).toBe(
      "Elegí un Profesional de la residencia con especialidad.",
    );
    expect(
      await owner.select().from(schema.careTeam).where(eq(schema.careTeam.residentId, carla)),
    ).toEqual([]);
  });

  it("nadie borra ni cambia a quién se asignó", async () => {
    const [row] = await owner
      .select({ id: schema.careTeam.id })
      .from(schema.careTeam)
      .where(and(eq(schema.careTeam.residentId, ana), isNull(schema.careTeam.endedAt)));
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.delete(schema.careTeam).where(eq(schema.careTeam.id, row!.id)),
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx
            .update(schema.careTeam)
            .set({ residentId: beto })
            .where(eq(schema.careTeam.id, row!.id)),
        ),
      ),
    ).toBe("42501");
  });

  it("una residencia no ve ni toca el equipo de otra", async () => {
    expect(await withTenant(app, orgB.admin, (tx) => listCareTeam(tx, ana))).toEqual([]);
    expect(await domainError(assign(orgB, ana, orgB.kinesiologist))).toBe(
      "Ese paciente no está activo: no se le puede armar el equipo.",
    );
    const [row] = await owner
      .select({ id: schema.careTeam.id })
      .from(schema.careTeam)
      .where(and(eq(schema.careTeam.residentId, ana), isNull(schema.careTeam.endedAt)));
    expect(
      await domainError(
        withTenant(app, orgB.admin, (tx) => removeFromCareTeam(tx, orgB.admin, row!.id)),
      ),
    ).toBe("Esa persona ya no está en el equipo.");
    expect(
      await pgErrorCode(
        withTenant(app, orgB.admin, (tx) =>
          tx.insert(schema.careTeam).values({
            organizationId: orgB.organizationId,
            siteId: orgB.siteId,
            residentId: ana,
            userId: orgB.kinesiologist.userId,
            specialtyId: orgB.specialties["Kinesiología"]!,
            createdBy: orgB.admin.userId,
          }),
        ),
      ),
    ).toBe("23503");
    // Lo de B no cambia la ronda de A, ni al revés.
    await assign(orgB, deB, orgB.kinesiologist);
    const round = await myRound(orgB, orgB.kinesiologist, "Kinesiología");
    expect(round.names).toEqual(["Fabiana"]);
    expect(round.counted).toEqual({ done: 0, total: 1 });
  });
});
