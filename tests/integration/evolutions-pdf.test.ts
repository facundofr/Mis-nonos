import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import {
  monthBounds,
  prepareMonthlyEvolutions,
  recentMonths,
} from "@/features/care/evolutions-export";
import { renderMonthlyEvolutions } from "@/features/care/evolutions-pdf";
import { listResidentEncountersBetween } from "@/features/care/queries";
import { evolutionSchema } from "@/features/care/schemas";
import { recordEvolution, voidEncounter } from "@/features/care/service";
import { residentDataSchema } from "@/features/residents/schemas";
import { startAdmission } from "@/features/residents/service";
import { queryPermissions } from "@/lib/auth/permission-queries";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { createOrganization } from "@/lib/organizations/create";

// PDF del mes con las evoluciones de un paciente (D12 del roadmap): qué
// entra, quién lo puede descargar y que cada descarga queda auditada.
// Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-pdf-evoluciones-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-pdf-evoluciones-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

const AR = "America/Argentina/Buenos_Aires";
// Miércoles 09/12/2026 12:00 en Argentina.
const NOW = new Date("2026-12-09T15:00:00Z");

type RoleKey = "master" | "admin" | "profesional" | "asistente";

interface Member extends TenantContext {
  roleId: string;
}

interface Org {
  organizationId: string;
  siteId: string;
  admin: Member;
  master: Member;
  kinesiologist: Member;
  psychologist: Member;
  carer: Member;
  residentId: string;
}

let orgA: Org;
let orgB: Org;

async function member(
  organizationId: string,
  name: string,
  role: RoleKey,
  specialtyId: string | null = null,
): Promise<Member> {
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
  return { organizationId, userId: user!.id, roleId: roleRow!.id };
}

async function setupOrg(name: string): Promise<Org> {
  const created = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: name,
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
  const specialty = (value: string) => rows.find((row) => row.name === value)!.id;
  const admin = await member(organizationId, "Elena Ruiz", "admin");
  const { residentId } = await withTenant(app, admin, (tx) =>
    startAdmission(
      tx,
      admin,
      siteId,
      residentDataSchema.parse({
        firstName: "Ana",
        lastName: "Prueba",
        admissionDate: "2026-10-14",
        admissionModality: "private",
        coverageType: "none",
      }),
    ),
  );
  await owner
    .update(schema.residents)
    .set({ status: "active", roomLabel: "4" })
    .where(eq(schema.residents.id, residentId));
  return {
    organizationId,
    siteId,
    admin,
    master: await member(organizationId, "Raúl Master", "master"),
    kinesiologist: await member(
      organizationId,
      "Pablo Kine",
      "profesional",
      specialty("Kinesiología"),
    ),
    psychologist: await member(
      organizationId,
      "Sofía Psico",
      "profesional",
      specialty("Psicología"),
    ),
    carer: await member(organizationId, "Jorge Suárez", "asistente"),
    residentId,
  };
}

async function evolve(
  org: Org,
  author: Member,
  notes: string,
  occurredDate: string,
  occurredTime: string,
): Promise<string> {
  return withTenant(app, author, (tx) =>
    recordEvolution(
      tx,
      author,
      {
        ...evolutionSchema.parse({ notes, occurredDate, occurredTime }),
        residentId: org.residentId,
      },
      NOW,
    ),
  );
}

const permissionsOf = (who: Member) =>
  queryPermissions(app, {
    organizationId: who.organizationId,
    userId: who.userId,
    roleId: who.roleId,
  });

async function exportAs(who: Member, residentId: string, month: string | null) {
  return prepareMonthlyEvolutions(app, who, await permissionsOf(who), {
    residentId,
    month,
    now: NOW,
  });
}

async function exportAudits(residentId: string) {
  return owner
    .select({
      actorUserId: schema.auditEvents.actorUserId,
      metadata: schema.auditEvents.metadata,
      changes: schema.auditEvents.changes,
    })
    .from(schema.auditEvents)
    .where(
      and(
        eq(schema.auditEvents.entityId, residentId),
        eq(schema.auditEvents.action, "care.evolutions_pdf_generated"),
      ),
    );
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg("Residencia A (PDF de evoluciones)"),
    setupOrg("Residencia B (PDF de evoluciones)"),
  ]);
  // A: una el domingo 30/11 a la noche (es de noviembre), tres de diciembre
  // vigentes y una de diciembre anulada.
  await evolve(orgA, orgA.kinesiologist, "Noviembre: marcha estable.", "2026-11-30", "23:30");
  await evolve(orgA, orgA.kinesiologist, "Diciembre: primera del mes.", "2026-12-01", "00:10");
  await evolve(orgA, orgA.psychologist, "Diciembre: entrevista semanal.", "2026-12-03", "15:00");
  const voided = await evolve(
    orgA,
    orgA.kinesiologist,
    "Cargada por error.",
    "2026-12-05",
    "10:00",
  );
  await withTenant(app, orgA.kinesiologist, (tx) =>
    voidEncounter(tx, orgA.kinesiologist, voided, { voidReason: "Era de otro paciente" }),
  );
  await evolve(
    orgA,
    orgA.kinesiologist,
    "Diciembre: ejercicios de equilibrio.",
    "2026-12-09",
    "11:00",
  );
  // B: su propia evolución de diciembre.
  await evolve(orgB, orgB.kinesiologist, "Residencia B: control.", "2026-12-02", "09:00");
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Meses", () => {
  it("el mes va de la medianoche del día 1 a la del 1 siguiente, en la hora de la sede", () => {
    expect(monthBounds("2026-12", AR)).toEqual({
      from: new Date("2026-12-01T03:00:00Z"),
      to: new Date("2027-01-01T03:00:00Z"),
    });
  });

  it("el selector ofrece el mes en curso y los anteriores", () => {
    expect(recentMonths("2026-02-15", 4)).toEqual(["2026-02", "2026-01", "2025-12", "2025-11"]);
  });
});

describe("Qué entra en el PDF", () => {
  it("solo las vigentes del mes pedido, de la más vieja a la más nueva", async () => {
    const december = await exportAs(orgA.admin, orgA.residentId, "2026-12");
    expect(december.ok).toBe(true);
    if (!december.ok) return;
    expect(december.report.month).toBe("2026-12");
    expect(december.report.encounters.map((row) => row.notes)).toEqual([
      "Diciembre: primera del mes.",
      "Diciembre: entrevista semanal.",
      "Diciembre: ejercicios de equilibrio.",
    ]);
    expect(december.report.encounters.map((row) => row.specialtyName)).toEqual([
      "Kinesiología",
      "Psicología",
      "Kinesiología",
    ]);
    expect(december.report.encounters[1]).toMatchObject({ authorName: "Sofía Psico" });

    const november = await exportAs(orgA.admin, orgA.residentId, "2026-11");
    expect(november.ok && november.report.encounters.map((row) => row.notes)).toEqual([
      "Noviembre: marcha estable.",
    ]);
    const empty = await exportAs(orgA.admin, orgA.residentId, "2026-10");
    expect(empty.ok && empty.report.encounters).toEqual([]);
  });

  it("genera un PDF", async () => {
    const result = await exportAs(orgA.master, orgA.residentId, "2026-12");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pdf = await renderMonthlyEvolutions({
      report: result.report,
      generatedAt: NOW,
      generatedBy: "Raúl Master",
    });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("cada descarga queda en la auditoría con el mes, sin el texto", async () => {
    const before = (await exportAudits(orgA.residentId)).length;
    await exportAs(orgA.admin, orgA.residentId, "2026-12");
    const audits = await exportAudits(orgA.residentId);
    expect(audits).toHaveLength(before + 1);
    const last = audits.find(
      (audit) =>
        audit.actorUserId === orgA.admin.userId &&
        (audit.metadata as { month?: string } | null)?.month === "2026-12",
    );
    expect(last?.metadata).toEqual({ month: "2026-12", evolutions: 3 });
    expect(JSON.stringify(audits)).not.toContain("Diciembre:");
  });
});

describe("Quién lo puede descargar", () => {
  it("Master y Administración sí; Profesional y Asistente no (403, sin auditoría)", async () => {
    expect((await exportAs(orgA.master, orgA.residentId, "2026-12")).ok).toBe(true);
    expect((await exportAs(orgA.admin, orgA.residentId, "2026-12")).ok).toBe(true);
    const before = (await exportAudits(orgA.residentId)).length;
    for (const who of [orgA.kinesiologist, orgA.carer]) {
      expect(await exportAs(who, orgA.residentId, "2026-12")).toMatchObject({
        ok: false,
        status: 403,
      });
    }
    expect(await exportAudits(orgA.residentId)).toHaveLength(before);
  });
});

describe("Pedidos inválidos", () => {
  it("el mes se valida: formato, demasiado viejo o todavía no empezado (400)", async () => {
    for (const month of [null, "", "2026-13", "26-12", "2026-1", "2026-12-01", "1999-12"]) {
      expect(await exportAs(orgA.admin, orgA.residentId, month)).toMatchObject({
        ok: false,
        status: 400,
      });
    }
    expect(await exportAs(orgA.admin, orgA.residentId, "2027-01")).toEqual({
      ok: false,
      status: 400,
      message: "Ese mes todavía no empezó.",
    });
  });

  it("un id inválido o de un paciente que no existe da 404", async () => {
    for (const residentId of ["abc", randomUUID()]) {
      expect(await exportAs(orgA.admin, residentId, "2026-12")).toMatchObject({
        ok: false,
        status: 404,
      });
    }
  });
});

describe("Aislamiento entre residencias", () => {
  it("un paciente de otra residencia da 404 y no queda auditado", async () => {
    const before = (await exportAudits(orgA.residentId)).length;
    expect(await exportAs(orgB.admin, orgA.residentId, "2026-12")).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await exportAudits(orgA.residentId)).toHaveLength(before);
  });

  it("la consulta no devuelve las evoluciones de otra residencia", async () => {
    const { from, to } = monthBounds("2026-12", AR);
    const fromB = await withTenant(app, orgB.admin, (tx) =>
      listResidentEncountersBetween(tx, { residentId: orgA.residentId, from, to }),
    );
    expect(fromB).toEqual([]);
    const own = await exportAs(orgB.admin, orgB.residentId, "2026-12");
    expect(own.ok && own.report.encounters.map((row) => row.notes)).toEqual([
      "Residencia B: control.",
    ]);
  });
});
