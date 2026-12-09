import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import { listVitalSigns } from "@/features/vitals/queries";
import { vitalSignSchema } from "@/features/vitals/schemas";
import { recordVitalSign, voidVitalSign } from "@/features/vitals/service";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant } from "@/lib/db/tenant";

import { domainError, pgErrorCode, resident, setupOrg, type TestOrg } from "./support/fixtures";

// Signos vitales y controles (B2, docs/decisions/0033): carga, anulación,
// auditoría sin valores, evento para las alertas, permisos y RLS entre
// residencias. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-controles-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-controles-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

// Miércoles 09/12/2026 12:00 en Argentina.
const NOW = new Date("2026-12-09T15:00:00Z");

let orgA: TestOrg;
let orgB: TestOrg;
let ana: string;
let egresada: string;
let deB: string;

const control = (values: Record<string, string>) =>
  vitalSignSchema.parse({ measuredDate: "2026-12-09", measuredTime: "10:30", ...values });

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg(owner, "Residencia A (controles)"),
    setupOrg(owner, "Residencia B (controles)"),
  ]);
  ana = await resident(owner, orgA, { firstName: "Ana" });
  egresada = await resident(owner, orgA, { firstName: "Berta", status: "discharged" });
  deB = await resident(owner, orgB, { firstName: "Carla" });
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Cargar un control", () => {
  it("guarda las medidas, audita sin valores y avisa al worker", async () => {
    const id = await withTenant(app, orgA.kinesiologist, (tx) =>
      recordVitalSign(
        tx,
        orgA.kinesiologist,
        { ...control({ weightKg: "68,5", temperatureC: "38,2" }), residentId: ana },
        NOW,
      ),
    );
    const [row] = await owner.select().from(schema.vitalSigns).where(eq(schema.vitalSigns.id, id));
    expect(row).toMatchObject({
      weightKg: 68.5,
      temperatureC: 38.2,
      systolic: null,
      siteId: orgA.siteId,
      createdBy: orgA.kinesiologist.userId,
      measuredAt: new Date("2026-12-09T13:30:00Z"),
    });
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, id));
    expect(audit).toMatchObject({ action: "vitals.recorded", entityType: "vital_sign" });
    expect(audit!.metadata).toEqual({ residentId: ana, medidas: ["weightKg", "temperatureC"] });
    expect(JSON.stringify(audit)).not.toContain("38.2");
    const events = await owner
      .select()
      .from(schema.domainEvents)
      .where(eq(schema.domainEvents.entityId, id));
    expect(events).toEqual([
      expect.objectContaining({ type: "vitals.recorded", payload: { residentId: ana } }),
    ]);
  });

  it("el mismo formulario dos veces no duplica", async () => {
    const clientRequestId = randomUUID();
    const input = { ...control({ spo2: "95" }), residentId: ana, clientRequestId };
    const first = await withTenant(app, orgA.admin, (tx) =>
      recordVitalSign(tx, orgA.admin, input, NOW),
    );
    const second = await withTenant(app, orgA.admin, (tx) =>
      recordVitalSign(tx, orgA.admin, input, NOW),
    );
    expect(second).toBe(first);
    const audits = await owner
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, first));
    expect(audits).toHaveLength(1);
  });

  it("no acepta tomas futuras ni pacientes que no están activos", async () => {
    expect(
      await domainError(
        withTenant(app, orgA.admin, (tx) =>
          recordVitalSign(
            tx,
            orgA.admin,
            { ...control({ heartRate: "70" }), measuredTime: "18:00", residentId: ana },
            NOW,
          ),
        ),
      ),
    ).toBe("La fecha y hora no pueden ser futuras.");
    expect(
      await domainError(
        withTenant(app, orgA.admin, (tx) =>
          recordVitalSign(
            tx,
            orgA.admin,
            { ...control({ heartRate: "70" }), residentId: egresada },
            NOW,
          ),
        ),
      ),
    ).toMatch(/no está activo/);
  });

  it("la base exige al menos una medida y la presión completa", async () => {
    const base = {
      organizationId: orgA.organizationId,
      siteId: orgA.siteId,
      residentId: ana,
      measuredAt: NOW,
      createdBy: orgA.admin.userId,
    };
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) => tx.insert(schema.vitalSigns).values(base)),
      ),
    ).toBe("23514");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.insert(schema.vitalSigns).values({ ...base, systolic: 120 }),
        ),
      ),
    ).toBe("23514");
  });
});

describe("Anular un control", () => {
  it("lo anula quien lo cargó o Administración; otro Profesional no", async () => {
    const id = await withTenant(app, orgA.kinesiologist, (tx) =>
      recordVitalSign(
        tx,
        orgA.kinesiologist,
        { ...control({ glucoseMgDl: "110" }), residentId: ana },
        NOW,
      ),
    );
    expect(
      await domainError(
        withTenant(app, orgA.psychologist, (tx) =>
          voidVitalSign(tx, orgA.psychologist, id, { voidReason: "No corresponde" }),
        ),
      ),
    ).toBe("Solo lo puede anular quien lo cargó o Administración.");
    await withTenant(app, orgA.admin, (tx) =>
      voidVitalSign(tx, orgA.admin, id, { voidReason: "Era de otro paciente" }),
    );
    expect(
      await domainError(
        withTenant(app, orgA.kinesiologist, (tx) =>
          voidVitalSign(tx, orgA.kinesiologist, id, { voidReason: "Otra vez" }),
        ),
      ),
    ).toBe("Ese control no existe o ya está anulado.");
    const list = await withTenant(app, orgA.kinesiologist, (tx) =>
      listVitalSigns(tx, { residentId: ana }),
    );
    expect(list.find((row) => row.id === id)).toMatchObject({
      voidReason: "Era de otro paciente",
      voidedByName: "Elena Ruiz",
    });
    const valid = await withTenant(app, orgA.kinesiologist, (tx) =>
      listVitalSigns(tx, { residentId: ana, validOnly: true }),
    );
    expect(valid.some((row) => row.id === id)).toBe(false);
    const audits = await owner
      .select({ action: schema.auditEvents.action })
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, id));
    expect(audits.map((audit) => audit.action).sort()).toEqual([
      "vitals.recorded",
      "vitals.voided",
    ]);
  });
});

describe("Permisos en la base", () => {
  it("Asistente no ve ni carga controles", async () => {
    const seen = await withTenant(app, orgA.carer, (tx) => listVitalSigns(tx, { residentId: ana }));
    expect(seen).toEqual([]);
    expect(
      await pgErrorCode(
        withTenant(app, orgA.carer, (tx) =>
          recordVitalSign(tx, orgA.carer, { ...control({ weightKg: "70" }), residentId: ana }, NOW),
        ),
      ),
    ).toBe("42501");
  });

  it("la app no puede borrar controles", async () => {
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.delete(schema.vitalSigns).where(eq(schema.vitalSigns.residentId, ana)),
        ),
      ),
    ).toBe("42501");
  });
});

describe("Aislamiento entre residencias", () => {
  it("B no ve los controles de A ni los puede anular", async () => {
    const fromB = await withTenant(app, orgB.admin, (tx) =>
      listVitalSigns(tx, { residentId: ana }),
    );
    expect(fromB).toEqual([]);
    const [some] = await owner
      .select({ id: schema.vitalSigns.id })
      .from(schema.vitalSigns)
      .where(and(eq(schema.vitalSigns.residentId, ana)));
    expect(
      await domainError(
        withTenant(app, orgB.admin, (tx) =>
          voidVitalSign(tx, orgB.admin, some!.id, { voidReason: "Ajeno" }),
        ),
      ),
    ).toBe("Ese control no existe o ya está anulado.");
  });

  it("B no puede cargar un control a un paciente de A", async () => {
    // Con el servicio: el paciente no existe para B.
    expect(
      await domainError(
        withTenant(app, orgB.admin, (tx) =>
          recordVitalSign(tx, orgB.admin, { ...control({ weightKg: "70" }), residentId: ana }, NOW),
        ),
      ),
    ).toMatch(/no está activo/);
    // Directo en la tabla, con la residencia de A: lo frena RLS.
    expect(
      await pgErrorCode(
        withTenant(app, orgB.admin, (tx) =>
          tx.insert(schema.vitalSigns).values({
            organizationId: orgA.organizationId,
            siteId: orgA.siteId,
            residentId: ana,
            measuredAt: NOW,
            weightKg: 70,
            createdBy: orgB.admin.userId,
          }),
        ),
      ),
    ).toBe("42501");
    // Con su propia residencia y un paciente de A: la clave compuesta no lo deja.
    expect(
      await pgErrorCode(
        withTenant(app, orgB.admin, (tx) =>
          tx.insert(schema.vitalSigns).values({
            organizationId: orgB.organizationId,
            siteId: orgB.siteId,
            residentId: ana,
            measuredAt: NOW,
            weightKg: 70,
            createdBy: orgB.admin.userId,
          }),
        ),
      ),
    ).toBe("23503");
    // Su propio paciente, sí.
    await withTenant(app, orgB.admin, (tx) =>
      recordVitalSign(tx, orgB.admin, { ...control({ weightKg: "70" }), residentId: deB }, NOW),
    );
  });
});
