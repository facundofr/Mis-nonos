import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import type { Month } from "@/features/attendance/history";
import { monthlyIndicators } from "@/features/reports/indicators";
import { queryPermissions } from "@/lib/auth/permission-queries";
import { createDb, createPool } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { createOrganization } from "@/lib/organizations/create";

// Indicadores del mes para la dirección (B5 del roadmap): los números
// coinciden con conteos directos sobre las tablas para un set de datos
// armado acá, otra residencia no los ve y solo los ven Master y
// Administración. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-indicadores-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-indicadores-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

const NOW = new Date("2026-12-09T15:00:00Z");
const NOVEMBER: Month = { year: 2026, month: 11 };
// Noviembre en la hora de Argentina (UTC-3).
const FROM = "2026-11-01T03:00:00Z";
const TO = "2026-12-01T03:00:00Z";
const at = (iso: string) => new Date(`${iso}-03:00`);

type RoleKey = "master" | "admin" | "profesional" | "asistente";

interface Member extends TenantContext {
  roleId: string;
}

interface Org {
  organizationId: string;
  siteId: string;
  admin: Member;
  master: Member;
  professional: Member;
  carer: Member;
  specialties: Map<string, string>;
}

let orgA: Org;
let orgB: Org;

async function member(organizationId: string, name: string, role: RoleKey): Promise<Member> {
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
    .values({ organizationId, userId: user!.id, roleId: roleRow!.id });
  return { organizationId, userId: user!.id, roleId: roleRow!.id };
}

async function setupOrg(name: string): Promise<Org> {
  const { organizationId, siteId } = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: name,
      siteName: "Sede central",
      adminEmail: `admin-${randomUUID()}@prueba.test`,
      adminName: "Administración",
    }),
  );
  const specialties = await owner
    .select({ id: schema.specialties.id, name: schema.specialties.name })
    .from(schema.specialties)
    .where(eq(schema.specialties.organizationId, organizationId));
  return {
    organizationId,
    siteId,
    admin: await member(organizationId, "Laura Pereyra", "admin"),
    master: await member(organizationId, "Raúl Master", "master"),
    professional: await member(organizationId, "Pablo Kine", "profesional"),
    carer: await member(organizationId, "Marta Gómez", "asistente"),
    specialties: new Map(specialties.map((row) => [row.name, row.id])),
  };
}

type ResidentInput = Partial<typeof schema.residents.$inferInsert>;

async function resident(org: Org, values: ResidentInput): Promise<string> {
  const [row] = await owner
    .insert(schema.residents)
    .values({
      organizationId: org.organizationId,
      siteId: org.siteId,
      firstName: "Paciente",
      lastName: "De Prueba",
      status: "active",
      ...values,
    })
    .returning({ id: schema.residents.id });
  return row!.id;
}

async function encounter(
  org: Org,
  residentId: string,
  specialty: string,
  iso: string,
  voided = false,
) {
  await owner.insert(schema.careEncounters).values({
    organizationId: org.organizationId,
    siteId: org.siteId,
    residentId,
    specialtyId: org.specialties.get(specialty)!,
    occurredAt: at(iso),
    reason: "Evolución",
    notes: "Texto clínico de prueba",
    createdBy: org.professional.userId,
    ...(voided
      ? { voidedAt: at(iso), voidedBy: org.admin.userId, voidReason: "Cargada por error" }
      : {}),
  });
}

async function emergency(org: Org, residentId: string, iso: string, transferred: boolean) {
  await owner.insert(schema.emergencies).values({
    organizationId: org.organizationId,
    siteId: org.siteId,
    residentId,
    startedAt: at(iso),
    description: "Emergencia de prueba",
    transferred,
    transferDestination: transferred ? "Hospital de prueba" : null,
    createdBy: org.carer.userId,
  });
}

async function punch(org: Org, who: Member, marks: [kind: "in" | "out", iso: string][]) {
  await owner.insert(schema.attendanceRecords).values(
    marks.map(([kind, iso]) => ({
      organizationId: org.organizationId,
      siteId: org.siteId,
      userId: who.userId,
      kind,
      occurredAt: at(iso),
    })),
  );
}

const permissionsOf = (who: Member) =>
  queryPermissions(app, {
    organizationId: who.organizationId,
    userId: who.userId,
    roleId: who.roleId,
  });

async function indicatorsAs(who: Member, org: Org, month: Month = NOVEMBER) {
  return monthlyIndicators(app, who, await permissionsOf(who), {
    siteId: org.siteId,
    month,
    now: NOW,
  });
}

async function indicatorsOk(who: Member, org: Org, month: Month = NOVEMBER) {
  const result = await indicatorsAs(who, org, month);
  if (!result.ok) throw new Error(`Se esperaban indicadores: ${result.status}`);
  return result.indicators;
}

/** Conteos directos sobre las tablas de una residencia, con el rol dueño (sin RLS). */
async function directCounts(org: Org) {
  const rows = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
    (await owner.execute<T>(query)).rows;
  const evolutions = await rows<{ specialty_id: string; evolutions: number; residents: number }>(
    sql`select specialty_id, count(*)::int as evolutions, count(distinct resident_id)::int as residents
        from care_encounters
        where organization_id = ${org.organizationId} and voided_at is null
          and occurred_at >= ${FROM}::timestamptz and occurred_at < ${TO}::timestamptz
        group by specialty_id`,
  );
  const [emergencies] = await rows<{ total: number; transferred: number }>(
    sql`select count(*)::int as total, count(*) filter (where transferred)::int as transferred
        from emergencies
        where organization_id = ${org.organizationId}
          and started_at >= ${FROM}::timestamptz and started_at < ${TO}::timestamptz`,
  );
  const [admissions] = await rows<{ total: number }>(
    sql`select count(*)::int as total from residents
        where organization_id = ${org.organizationId}
          and status not in ('admission_draft', 'admission_cancelled')
          and admission_date >= '2026-11-01' and admission_date < '2026-12-01'`,
  );
  const discharges = await rows<{ reason: string; total: number }>(
    sql`select discharge_reason as reason, count(*)::int as total from residents
        where organization_id = ${org.organizationId} and status = 'discharged'
          and discharge_date >= '2026-11-01' and discharge_date < '2026-12-01'
        group by discharge_reason`,
  );
  // Horas: cada salida con la entrada anterior de la misma persona (menos de
  // 36 h antes), si la entrada es del mes.
  const [staff] = await rows<{ seconds: number; people: number; sessions: number }>(
    sql`select coalesce(sum(extract(epoch from occurred_at - prev_at)), 0)::int as seconds,
               count(*)::int as sessions,
               (select count(distinct user_id)::int from attendance_records
                 where organization_id = ${org.organizationId}
                   and occurred_at >= ${FROM}::timestamptz and occurred_at < ${TO}::timestamptz) as people
        from (
          select kind, occurred_at,
                 lag(kind) over w as prev_kind, lag(occurred_at) over w as prev_at
          from attendance_records
          where organization_id = ${org.organizationId}
          window w as (partition by user_id order by occurred_at)
        ) marks
        where kind = 'out' and prev_kind = 'in'
          and occurred_at - prev_at < interval '36 hours'
          and prev_at >= ${FROM}::timestamptz and prev_at < ${TO}::timestamptz`,
  );
  return {
    evolutions,
    emergencies: emergencies!,
    admissions: admissions!,
    discharges,
    staff: staff!,
  };
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg("Residencia A (indicadores)"),
    setupOrg("Residencia B (indicadores)"),
  ]);

  // A: pacientes con ingresos y egresos de varios meses.
  const ana = await resident(orgA, { firstName: "Ana", admissionDate: "2026-11-05" });
  const beto = await resident(orgA, { firstName: "Beto", admissionDate: "2026-10-20" });
  await resident(orgA, {
    status: "discharged",
    admissionDate: "2026-11-02",
    dischargeDate: "2026-11-25",
    dischargeReason: "alta",
  });
  await resident(orgA, {
    status: "discharged",
    admissionDate: "2026-01-10",
    dischargeDate: "2026-11-30",
    dischargeReason: "fallecimiento",
  });
  // Borrador de ingreso: no cuenta.
  await resident(orgA, { status: "admission_draft", admissionDate: "2026-11-10" });
  // Egreso de diciembre: no cuenta en noviembre.
  await resident(orgA, {
    status: "discharged",
    admissionDate: "2026-03-01",
    dischargeDate: "2026-12-01",
    dischargeReason: "traslado",
  });

  await encounter(orgA, ana, "Kinesiología", "2026-11-03T10:00:00");
  await encounter(orgA, ana, "Kinesiología", "2026-11-10T10:00:00");
  await encounter(orgA, beto, "Kinesiología", "2026-11-10T11:00:00");
  await encounter(orgA, beto, "Kinesiología", "2026-11-12T11:00:00", true);
  await encounter(orgA, beto, "Kinesiología", "2026-10-31T23:30:00");
  await encounter(orgA, beto, "Kinesiología", "2026-12-01T00:10:00");
  await encounter(orgA, beto, "Psicología", "2026-11-15T15:00:00");

  await emergency(orgA, ana, "2026-11-04T03:00:00", true);
  await emergency(orgA, beto, "2026-11-20T18:00:00", false);
  await emergency(orgA, beto, "2026-10-31T22:00:00", false);

  await punch(orgA, orgA.carer, [
    ["in", "2026-11-03T06:00:00"],
    ["out", "2026-11-03T14:00:00"],
    // Entrada sin salida: no suma horas.
    ["in", "2026-11-07T06:00:00"],
    ["in", "2026-11-08T06:00:00"],
    ["out", "2026-11-08T12:00:00"],
  ]);
  await punch(orgA, orgA.professional, [
    ["in", "2026-11-05T08:00:00"],
    ["out", "2026-11-05T16:30:00"],
  ]);

  // B: otros números, para ver que no se mezclan.
  const carla = await resident(orgB, { firstName: "Carla", admissionDate: "2026-11-11" });
  await encounter(orgB, carla, "Psicología", "2026-11-11T09:00:00");
  await emergency(orgB, carla, "2026-11-12T09:00:00", false);
  await punch(orgB, orgB.carer, [
    ["in", "2026-11-11T06:00:00"],
    ["out", "2026-11-11T18:00:00"],
  ]);
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("los números coinciden con conteos directos sobre las tablas (criterio de B5)", () => {
  it("evoluciones por especialidad", async () => {
    const page = await indicatorsOk(orgA.admin, orgA);
    const direct = await directCounts(orgA);
    const withData = page.evolutions!.filter((row) => row.evolutions > 0);
    expect(
      withData.map(({ specialtyId, evolutions, residents }) => ({
        specialty_id: specialtyId,
        evolutions,
        residents,
      })),
    ).toEqual(
      expect.arrayContaining(direct.evolutions.map((row) => expect.objectContaining({ ...row }))),
    );
    expect(withData).toHaveLength(direct.evolutions.length);
    // Las vigentes de noviembre: sin la anulada, la de octubre ni la de diciembre.
    const byName = new Map(page.evolutions!.map((row) => [row.name, row]));
    expect(byName.get("Kinesiología")).toMatchObject({ evolutions: 3, residents: 2 });
    expect(byName.get("Psicología")).toMatchObject({ evolutions: 1, residents: 1 });
    // Las especialidades activas sin evoluciones aparecen en cero.
    expect(page.evolutions!.length).toBeGreaterThan(withData.length);
  });

  it("emergencias, ingresos y egresos", async () => {
    const page = await indicatorsOk(orgA.master, orgA);
    const direct = await directCounts(orgA);
    expect(page.emergencies).toEqual(direct.emergencies);
    expect(page.emergencies).toEqual({ total: 2, transferred: 1 });
    expect(page.admissions).toBe(direct.admissions.total);
    expect(page.admissions).toBe(2);
    expect(page.discharges.total).toBe(direct.discharges.reduce((sum, row) => sum + row.total, 0));
    for (const row of direct.discharges) {
      expect(page.discharges.byReason[row.reason as "alta"]).toBe(row.total);
    }
    expect(page.discharges).toEqual({
      total: 2,
      byReason: { alta: 1, traslado: 0, fallecimiento: 1, otro: 0 },
    });
  });

  it("horas del personal", async () => {
    const page = await indicatorsOk(orgA.admin, orgA);
    const direct = await directCounts(orgA);
    expect(page.staff!.ms).toBe(direct.staff.seconds * 1000);
    expect(page.staff!.sessions).toBe(direct.staff.sessions);
    expect(page.staff!.people).toBe(direct.staff.people);
    expect(page.staff).toEqual({
      people: 2,
      ms: (8 + 6 + 8.5) * 3600_000,
      sessions: 3,
      gaps: 1,
    });
  });

  it("solo números: nada de nombres ni textos de los pacientes", async () => {
    const page = await indicatorsOk(orgA.admin, orgA);
    const text = JSON.stringify(page);
    for (const value of ["Ana", "Beto", "Texto clínico", "Emergencia de prueba", "Marta"]) {
      expect(text).not.toContain(value);
    }
  });

  it("un mes sin datos da ceros", async () => {
    const page = await indicatorsOk(orgA.admin, orgA, { year: 2026, month: 6 });
    expect(page.emergencies).toEqual({ total: 0, transferred: 0 });
    expect(page.admissions).toBe(0);
    expect(page.discharges.total).toBe(0);
    expect(page.staff).toEqual({ people: 0, ms: 0, sessions: 0, gaps: 0 });
    expect(page.evolutions!.every((row) => row.evolutions === 0)).toBe(true);
  });
});

describe("aislamiento entre residencias", () => {
  it("otra residencia ve solo sus números, que coinciden con sus tablas", async () => {
    const page = await indicatorsOk(orgB.admin, orgB);
    const direct = await directCounts(orgB);
    expect(page.emergencies).toEqual(direct.emergencies);
    expect(page.emergencies).toEqual({ total: 1, transferred: 0 });
    expect(page.admissions).toBe(1);
    expect(page.discharges.total).toBe(0);
    expect(page.staff).toMatchObject({ people: 1, ms: 12 * 3600_000 });
    const byName = new Map(page.evolutions!.map((row) => [row.name, row.evolutions]));
    expect(byName.get("Kinesiología")).toBe(0);
    expect(byName.get("Psicología")).toBe(1);
  });

  it("la sede de otra residencia da 404", async () => {
    expect(await indicatorsAs(orgB.admin, orgA)).toMatchObject({ ok: false, status: 404 });
    expect(await indicatorsAs(orgA.admin, orgB)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("quién los ve", () => {
  it("Profesional y Asistente no (403)", async () => {
    for (const who of [orgA.professional, orgA.carer]) {
      expect(await indicatorsAs(who, orgA)).toMatchObject({ ok: false, status: 403 });
    }
  });

  it("sin el módulo del cuidado, no hay evoluciones ni emergencias", async () => {
    await owner
      .update(schema.organizationModules)
      .set({ enabled: false })
      .where(
        and(
          eq(schema.organizationModules.organizationId, orgB.organizationId),
          eq(schema.organizationModules.moduleKey, "care"),
        ),
      );
    const page = await indicatorsOk(orgB.admin, orgB);
    expect(page.evolutions).toBeNull();
    expect(page.emergencies).toBeNull();
    expect(page.admissions).toBe(1);
    expect(page.staff).toMatchObject({ people: 1 });
  });
});
