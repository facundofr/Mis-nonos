import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import {
  formatDuration,
  monthRecordsWindow,
  monthSessions,
  summarizeByPerson,
  type Month,
} from "@/features/attendance/history";
import { prepareHoursCsv } from "@/features/attendance/hours-export";
import { recordsBetween } from "@/features/attendance/queries";
import { queryPermissions } from "@/lib/auth/permission-queries";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { createOrganization } from "@/lib/organizations/create";

// Horas del mes en CSV (B3 del roadmap): los totales coinciden con los del
// historial de fichaje, solo lo descarga quien ve el historial, queda en la
// auditoría y no cruza residencias. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-horas-csv-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-horas-csv-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

const TZ = "America/Argentina/Buenos_Aires";
const NOW = new Date("2026-12-09T15:00:00Z");
const NOVEMBER: Month = { year: 2026, month: 11 };
const at = (iso: string) => new Date(`${iso}-03:00`);

type RoleKey = "master" | "admin" | "profesional" | "asistente";

interface Member extends TenantContext {
  roleId: string;
  name: string;
}

interface Org {
  organizationId: string;
  siteId: string;
  admin: Member;
  master: Member;
  professional: Member;
  carer: Member;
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
  return { organizationId, userId: user!.id, roleId: roleRow!.id, name };
}

async function setupOrg(name: string, prefix: string): Promise<Org> {
  const { organizationId, siteId } = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: name,
      siteName: "Sede central",
      adminEmail: `admin-${randomUUID()}@prueba.test`,
      adminName: "Administración",
    }),
  );
  return {
    organizationId,
    siteId,
    admin: await member(organizationId, `${prefix} Laura Pereyra`, "admin"),
    master: await member(organizationId, `${prefix} Raúl Master`, "master"),
    professional: await member(organizationId, `${prefix} Jorge Suárez`, "profesional"),
    carer: await member(organizationId, `${prefix} Marta Gómez`, "asistente"),
  };
}

/** Registros con la hora que se quiera (el dueño no pasa por RLS). */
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

async function csvAs(who: Member, org: Org, month: string | null) {
  return prepareHoursCsv(app, who, await permissionsOf(who), {
    siteId: org.siteId,
    month,
    now: NOW,
  });
}

/** Lo que muestra el historial del mes (/fichaje/historial): la misma consulta y la misma cuenta. */
async function historyAs(who: Member, org: Org, month: Month) {
  const records = await withTenant(app, who, (tx) =>
    recordsBetween(tx, { siteId: org.siteId, ...monthRecordsWindow(month, TZ, NOW) }),
  );
  return summarizeByPerson(monthSessions(records, { month, timeZone: TZ, now: NOW }));
}

/** El CSV en filas: sin BOM, renglones CRLF, separador ";". */
function parse(csv: string) {
  expect(csv.startsWith("﻿")).toBe(true);
  const [header, ...rows] = csv
    .slice(1)
    .trimEnd()
    .split("\r\n")
    .map((line) => line.split(";"));
  return { header: header!, rows };
}

/** "27,50" → minutos. */
const minutes = (hours: string) => Math.round(Number(hours.replace(",", ".")) * 60);

async function exportAudits(org: Org) {
  return owner
    .select({
      actorUserId: schema.auditEvents.actorUserId,
      metadata: schema.auditEvents.metadata,
    })
    .from(schema.auditEvents)
    .where(
      and(
        eq(schema.auditEvents.organizationId, org.organizationId),
        eq(schema.auditEvents.action, "attendance.hours_exported"),
      ),
    );
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg("Residencia A (horas en CSV)", "A ·"),
    setupOrg("Residencia B (horas en CSV)", "B ·"),
  ]);
  await punch(orgA, orgA.carer, [
    ["in", "2026-11-03T06:00:00"],
    ["out", "2026-11-03T14:00:00"],
    ["in", "2026-11-04T06:00:00"],
    ["out", "2026-11-04T13:30:00"],
    // Guardia de 12 h que cruza el cambio de mes: es del 30/11.
    ["in", "2026-11-30T22:00:00"],
    ["out", "2026-12-01T10:00:00"],
  ]);
  await punch(orgA, orgA.professional, [
    // 31/10 a la noche: es de octubre.
    ["in", "2026-10-31T23:00:00"],
    ["out", "2026-11-01T07:00:00"],
    ["in", "2026-11-03T14:00:00"],
    ["out", "2026-11-03T22:20:00"],
    // Entrada sin salida: no suma horas.
    ["in", "2026-11-10T08:00:00"],
    ["in", "2026-11-12T08:00:00"],
    ["out", "2026-11-12T16:00:00"],
  ]);
  await punch(orgA, orgA.admin, [
    ["in", "2026-11-20T09:00:00"],
    ["out", "2026-11-20T17:45:00"],
  ]);
  await punch(orgB, orgB.carer, [
    ["in", "2026-11-03T06:00:00"],
    ["out", "2026-11-03T18:00:00"],
  ]);
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("los totales del CSV coinciden con los del historial (criterio de B3)", () => {
  it("las mismas personas, con las mismas horas, días y estadías sin cerrar", async () => {
    const result = await csvAs(orgA.admin, orgA, "2026-11");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { header, rows } = parse(result.csv);
    const history = await historyAs(orgA.admin, orgA, NOVEMBER);

    expect(rows.map((row) => row[0])).toEqual(history.map((person) => person.name));
    for (const [index, person] of history.entries()) {
      const row = rows[index]!;
      const [total, days, gaps] = row.slice(-3) as [string, string, string];
      // El historial muestra formatDuration(ms): "27 h 30 min".
      expect(minutes(total)).toBe(Math.round(person.ms / 60_000));
      expect(formatDuration(minutes(total) * 60_000)).toBe(formatDuration(person.ms));
      expect(Number(days)).toBe(person.days);
      expect(Number(gaps)).toBe(person.gaps);
      // Y cada día, lo del calendario de esa persona.
      for (const [day, ms] of person.msByDay) {
        const [year, month, date] = day.split("-");
        expect(minutes(row[header.indexOf(`${date}/${month}/${year}`)]!)).toBe(
          Math.round(ms / 60_000),
        );
      }
    }
  });

  it("con los valores esperados para este set de datos", async () => {
    const result = await csvAs(orgA.admin, orgA, "2026-11");
    if (!result.ok) throw new Error(result.message);
    const { header, rows } = parse(result.csv);
    expect(header).toHaveLength(1 + 30 + 3);
    const byName = new Map(rows.map((row) => [row[0], row]));
    expect(byName.get("A · Marta Gómez")!.slice(-3)).toEqual(["27,50", "3", "0"]);
    expect(byName.get("A · Marta Gómez")![header.indexOf("30/11/2026")]).toBe("12,00");
    expect(byName.get("A · Jorge Suárez")!.slice(-3)).toEqual(["16,33", "3", "1"]);
    expect(byName.get("A · Laura Pereyra")!.slice(-3)).toEqual(["8,75", "1", "0"]);
    expect(rows).toHaveLength(3);
  });

  it("cada mes trae sus estadías: la del 31/10 va en octubre", async () => {
    const october = await csvAs(orgA.admin, orgA, "2026-10");
    if (!october.ok) throw new Error(october.message);
    const { header, rows } = parse(october.csv);
    expect(rows.map((row) => row[0])).toEqual(["A · Jorge Suárez"]);
    expect(rows[0]![header.indexOf("31/10/2026")]).toBe("8,00");
  });
});

describe("auditoría y permisos", () => {
  it("cada descarga queda en la auditoría con el mes y cuántas personas, sin nombres", async () => {
    const before = (await exportAudits(orgA)).length;
    await csvAs(orgA.master, orgA, "2026-11");
    const audits = await exportAudits(orgA);
    expect(audits).toHaveLength(before + 1);
    expect(audits.find((audit) => audit.actorUserId === orgA.master.userId)?.metadata).toEqual({
      month: "2026-11",
      people: 3,
    });
    expect(JSON.stringify(audits)).not.toContain("Marta");
  });

  it("Profesional y Asistente no lo descargan (403, sin auditoría)", async () => {
    const before = (await exportAudits(orgA)).length;
    for (const who of [orgA.professional, orgA.carer]) {
      expect(await csvAs(who, orgA, "2026-11")).toMatchObject({ ok: false, status: 403 });
    }
    expect(await exportAudits(orgA)).toHaveLength(before);
  });

  it("el mes se valida: formato o todavía no empezado (400)", async () => {
    for (const month of [null, "", "2026-13", "2026-1", "26-11", "1999-12"]) {
      expect(await csvAs(orgA.admin, orgA, month)).toMatchObject({ ok: false, status: 400 });
    }
    expect(await csvAs(orgA.admin, orgA, "2027-01")).toEqual({
      ok: false,
      status: 400,
      message: "Ese mes todavía no empezó.",
    });
    // El mes en curso sí.
    expect((await csvAs(orgA.admin, orgA, "2026-12")).ok).toBe(true);
  });
});

describe("aislamiento entre residencias", () => {
  it("cada residencia ve solo a su personal", async () => {
    const b = await csvAs(orgB.admin, orgB, "2026-11");
    if (!b.ok) throw new Error(b.message);
    expect(parse(b.csv).rows.map((row) => row[0])).toEqual(["B · Marta Gómez"]);
    const a = await csvAs(orgA.admin, orgA, "2026-11");
    if (!a.ok) throw new Error(a.message);
    expect(a.csv).not.toContain("B ·");
  });

  it("la sede de otra residencia da 404 y no queda auditado", async () => {
    const before = (await exportAudits(orgB)).length;
    expect(await csvAs(orgA.admin, orgB, "2026-11")).toMatchObject({ ok: false, status: 404 });
    expect(await exportAudits(orgB)).toHaveLength(before);
  });
});
