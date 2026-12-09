import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import { findKioskSite } from "@/features/attendance/kiosk";
import { recentRecords } from "@/features/attendance/queries";
import { deriveAttendanceQrKey, signRotatingCode } from "@/features/attendance/rotating-code";
import {
  EXPIRED_CODE_MESSAGE,
  INVALID_TOKEN_MESSAGE,
  isValidAttendanceToken,
  recordAttendance,
  setAttendanceQrMode,
} from "@/features/attendance/service";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";
import { createOrganization } from "@/lib/organizations/create";

// QR de fichaje que cambia (C7 del roadmap, docs/decisions/0030): el código
// de la pantalla vale 60 s, solo en su residencia, y el impreso deja de
// servir. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-qr-rotativo-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-qr-rotativo-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

const qrKey = deriveAttendanceQrKey("clave-de-prueba-".repeat(3));

type RoleKey = "master" | "admin" | "profesional" | "asistente";

interface Org {
  organizationId: string;
  siteId: string;
  admin: TenantContext;
  carer: TenantContext;
  professional: TenantContext;
}

let orgA: Org;
let orgB: Org;

async function member(organizationId: string, name: string, role: RoleKey) {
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
  return { organizationId, userId: user!.id };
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
  return {
    organizationId,
    siteId,
    admin: await member(organizationId, "Laura Pereyra", "admin"),
    carer: await member(organizationId, "Marta Gómez", "asistente"),
    professional: await member(organizationId, "Pablo Kine", "profesional"),
  };
}

async function siteOf(org: Org) {
  const [site] = await owner
    .select({
      token: schema.sites.attendanceToken,
      mode: schema.sites.attendanceQrMode,
    })
    .from(schema.sites)
    .where(eq(schema.sites.id, org.siteId));
  return site!;
}

/** El código que mostraría la pantalla de la sede en ese momento. */
async function screenCode(org: Org, now: Date): Promise<string> {
  const { token } = await siteOf(org);
  return signRotatingCode({
    key: qrKey,
    organizationId: org.organizationId,
    siteId: org.siteId,
    token,
    now,
  });
}

/** El error de PostgreSQL de una operación que tiene que fallar. */
async function pgError(operation: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await operation;
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause ?? error;
    return cause as { code?: string; message: string };
  }
  throw new Error("Se esperaba un error de PostgreSQL, pero la operación funcionó");
}

function record(who: TenantContext, org: Org, token: string, now: Date) {
  return withTenant(app, who, (tx) =>
    recordAttendance(tx, who, { siteId: org.siteId, token, qrKey }, now),
  );
}

async function recordsOf(who: TenantContext, org: Org) {
  return withTenant(app, who, (tx) =>
    recentRecords(tx, { siteId: org.siteId, userId: who.userId, limit: 10 }),
  );
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg("Residencia A (QR que cambia)"),
    setupOrg("Residencia B (QR que cambia)"),
  ]);
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("modo del QR", () => {
  it("por defecto es el QR impreso, que funciona como siempre", async () => {
    const { token, mode } = await siteOf(orgA);
    expect(mode).toBe("printed");
    expect(
      await withTenant(app, orgA.admin, (tx) => isValidAttendanceToken(tx, orgA.siteId, token)),
    ).toBe(true);
    // Con el QR impreso, un código de pantalla no vale.
    const code = await screenCode(orgA, new Date());
    await expect(record(orgA.professional, orgA, code, new Date())).rejects.toThrow(
      INVALID_TOKEN_MESSAGE,
    );
  });

  it("solo quien gestiona la configuración lo cambia", async () => {
    for (const who of [orgA.carer, orgA.professional]) {
      await expect(
        withTenant(app, who, (tx) => setAttendanceQrMode(tx, who, orgA.siteId, "rotating")),
      ).rejects.toBeInstanceOf(DomainError);
    }
    expect((await siteOf(orgA)).mode).toBe("printed");
  });

  it("al pasar al QR que cambia, el código fijo cambia y queda en la auditoría", async () => {
    const before = await siteOf(orgA);
    const result = await withTenant(app, orgA.admin, (tx) =>
      setAttendanceQrMode(tx, orgA.admin, orgA.siteId, "rotating"),
    );
    expect(result).toEqual({ changed: true, tokenRotated: true });
    const after = await siteOf(orgA);
    expect(after.mode).toBe("rotating");
    expect(after.token).toMatch(/^[0-9a-f]{64}$/);
    expect(after.token).not.toBe(before.token);

    // Elegir lo mismo otra vez no cambia nada.
    expect(
      await withTenant(app, orgA.admin, (tx) =>
        setAttendanceQrMode(tx, orgA.admin, orgA.siteId, "rotating"),
      ),
    ).toEqual({ changed: false, tokenRotated: false });

    const audits = await owner
      .select({
        changes: schema.auditEvents.changes,
        metadata: schema.auditEvents.metadata,
      })
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.organizationId, orgA.organizationId),
          eq(schema.auditEvents.action, "attendance.qr_mode_changed"),
        ),
      );
    expect(audits).toEqual([
      {
        changes: { attendanceQrMode: { antes: "printed", despues: "rotating" } },
        metadata: { tokenRotated: true },
      },
    ]);
    // El código nunca va a la auditoría.
    expect(JSON.stringify(audits)).not.toContain(after.token);
  });
});

describe("fichar con el QR que cambia (criterio de aceptación de C7)", () => {
  it("un código vigente (menos de 60 s) permite fichar", async () => {
    const issued = new Date();
    const code = await screenCode(orgA, issued);
    const entry = await record(orgA.carer, orgA, code, new Date(issued.getTime() + 45_000));
    expect(entry.kind).toBe("in");
    expect((await recordsOf(orgA.carer, orgA)).map((row) => row.kind)).toEqual(["in"]);
  });

  it("un código de hace más de 60 s no permite fichar", async () => {
    const issued = new Date(Date.now() - 61_000);
    const code = await screenCode(orgA, issued);
    await expect(record(orgA.professional, orgA, code, new Date())).rejects.toThrow(
      EXPIRED_CODE_MESSAGE,
    );
    // Justo a los 60 s, tampoco.
    const edge = await screenCode(orgA, new Date("2026-12-09T10:00:00Z"));
    await expect(
      record(orgA.professional, orgA, edge, new Date("2026-12-09T10:01:00Z")),
    ).rejects.toThrow(EXPIRED_CODE_MESSAGE);
    expect(await recordsOf(orgA.professional, orgA)).toEqual([]);
  });

  it("un código de otra residencia no permite fichar", async () => {
    await withTenant(app, orgB.admin, (tx) =>
      setAttendanceQrMode(tx, orgB.admin, orgB.siteId, "rotating"),
    );
    const now = new Date();
    const codeOfB = await screenCode(orgB, now);
    // Alguien de A con el código de la pantalla de B, en el momento.
    await expect(record(orgA.professional, orgA, codeOfB, now)).rejects.toThrow(
      INVALID_TOKEN_MESSAGE,
    );
    // Aunque mande la sede de B, RLS no la deja ver: tampoco ficha.
    await expect(
      withTenant(app, orgA.professional, (tx) =>
        recordAttendance(tx, orgA.professional, { siteId: orgB.siteId, token: codeOfB, qrKey }),
      ),
    ).rejects.toThrow(INVALID_TOKEN_MESSAGE);
    expect(await recordsOf(orgA.professional, orgA)).toEqual([]);
    // En B, el mismo código sí vale.
    expect((await record(orgB.carer, orgB, codeOfB, now)).kind).toBe("in");
  });

  it("el QR impreso ya no sirve, ni con el código nuevo", async () => {
    const { token } = await siteOf(orgA);
    await expect(record(orgA.professional, orgA, token, new Date())).rejects.toThrow(
      INVALID_TOKEN_MESSAGE,
    );
  });

  it("un código armado con otra clave o tocado no sirve, y sin clave ninguno vale", async () => {
    const now = new Date();
    const { token } = await siteOf(orgA);
    const forged = signRotatingCode({
      key: deriveAttendanceQrKey("otra-clave-cualquiera-".repeat(2)),
      organizationId: orgA.organizationId,
      siteId: orgA.siteId,
      token,
      now,
    });
    await expect(record(orgA.professional, orgA, forged, now)).rejects.toThrow(
      INVALID_TOKEN_MESSAGE,
    );
    const code = await screenCode(orgA, now);
    await expect(
      withTenant(app, orgA.professional, (tx) =>
        recordAttendance(tx, orgA.professional, { siteId: orgA.siteId, token: code }, now),
      ),
    ).rejects.toThrow(INVALID_TOKEN_MESSAGE);
  });

  it("al volver al QR impreso, vale el código fijo y no los de la pantalla", async () => {
    await withTenant(app, orgA.admin, (tx) =>
      setAttendanceQrMode(tx, orgA.admin, orgA.siteId, "printed"),
    );
    const now = new Date();
    const { token } = await siteOf(orgA);
    await expect(record(orgA.professional, orgA, await screenCode(orgA, now), now)).rejects.toThrow(
      INVALID_TOKEN_MESSAGE,
    );
    expect((await record(orgA.professional, orgA, token, now)).kind).toBe("in");
  });
});

describe("pantalla fija (sin sesión)", () => {
  it("averigua la sede y el modo por el código del enlace, y nada más", async () => {
    const a = await siteOf(orgA);
    const b = await siteOf(orgB);
    expect(await findKioskSite(app, a.token)).toEqual({
      organizationId: orgA.organizationId,
      siteId: orgA.siteId,
      qrMode: "printed",
    });
    expect(await findKioskSite(app, b.token)).toEqual({
      organizationId: orgB.organizationId,
      siteId: orgB.siteId,
      qrMode: "rotating",
    });
    expect(await findKioskSite(app, "0".repeat(64))).toBeNull();
    expect(await findKioskSite(app, "no-es-un-codigo")).toBeNull();
  });

  it("una sede desactivada no muestra el QR", async () => {
    const { token } = await siteOf(orgB);
    await owner
      .update(schema.sites)
      .set({ status: "inactive" })
      .where(eq(schema.sites.id, orgB.siteId));
    try {
      expect(await findKioskSite(app, token)).toBeNull();
    } finally {
      await owner
        .update(schema.sites)
        .set({ status: "active" })
        .where(eq(schema.sites.id, orgB.siteId));
    }
  });

  it("solo el rol sin login ejecuta la función; la app sin él, no", async () => {
    const { token } = await siteOf(orgA);
    const direct = await pgError(
      app.execute(sql`select * from app.attendance_kiosk_site(${token})`),
    );
    expect(direct.code).toBe("42501");
    // El rol sin login no lee la tabla de sedes.
    const table = await pgError(
      app.transaction(async (tx) => {
        await tx.execute(sql`set local role r360_public`);
        await tx.execute(sql`select attendance_token from sites limit 1`);
      }),
    );
    expect(table.code).toBe("42501");
    expect(table.message).toMatch(/permission denied/);
  });
});
