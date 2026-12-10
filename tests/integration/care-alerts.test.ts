import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import { countOpenAlerts, listOpenAlerts, listResidentAlerts } from "@/features/alerts/queries";
import { resolveAlertSchema } from "@/features/alerts/schemas";
import {
  evaluateCareAlertEvent,
  resolveAlert,
  VOIDED_SOURCE_NOTE,
} from "@/features/alerts/service";
import { emergencySchema } from "@/features/care/schemas";
import { recordEmergency } from "@/features/care/service";
import { vitalSignSchema } from "@/features/vitals/schemas";
import { recordVitalSign, voidVitalSign } from "@/features/vitals/service";
import { createDb, createPool } from "@/lib/db/client";
import { withSystemTenant, withTenant } from "@/lib/db/tenant";

import { domainError, pgErrorCode, resident, setupOrg, type TestOrg } from "./support/fixtures";

// Alertas por reglas, sin IA (A4, docs/decisions/0034): las crea el worker a
// partir de los eventos, una por paciente, regla y ventana; avisan a Master
// y Administración; solo ellos las ven y las revisan. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-alertas-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-alertas-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

// Miércoles 09/12/2026 12:00 en Argentina.
const NOW = new Date("2026-12-09T15:00:00Z");

let orgA: TestOrg;
let orgB: TestOrg;
let ana: string;
let beto: string;
let carlos: string;
let dora: string;
let deB: string;

async function control(
  org: TestOrg,
  residentId: string,
  values: Record<string, string>,
  measuredDate: string,
  measuredTime = "10:00",
): Promise<string> {
  const input = vitalSignSchema.parse({ measuredDate, measuredTime, ...values });
  return withTenant(app, org.kinesiologist, (tx) =>
    recordVitalSign(tx, org.kinesiologist, { ...input, residentId }, NOW),
  );
}

async function emergency(org: TestOrg, residentId: string, startedDate: string): Promise<string> {
  const input = emergencySchema.parse({
    startedDate,
    startedTime: "08:00",
    description: "Caída en el baño (dato ficticio)",
  });
  return withTenant(app, org.kinesiologist, (tx) =>
    recordEmergency(tx, org.kinesiologist, { ...input, residentId }, NOW),
  );
}

/** Lo que hace el worker con un evento: withSystemTenant de la residencia del evento. */
function evaluate(organizationId: string, type: string, entityId: string) {
  return withSystemTenant(app, organizationId, (tx) =>
    evaluateCareAlertEvent(tx, { organizationId, type, entityId }),
  );
}

const alertsOf = (residentId: string) =>
  owner.select().from(schema.careAlerts).where(eq(schema.careAlerts.residentId, residentId));

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg(owner, "Residencia A (alertas)"),
    setupOrg(owner, "Residencia B (alertas)"),
  ]);
  ana = await resident(owner, orgA, { firstName: "Ana" });
  beto = await resident(owner, orgA, { firstName: "Beto" });
  carlos = await resident(owner, orgA, { firstName: "Carlos" });
  dora = await resident(owner, orgA, { firstName: "Dora" });
  deB = await resident(owner, orgB, { firstName: "Elsa" });
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Control fuera de rango", () => {
  let alertId: string;

  it("crea la alerta, avisa a Master y Administración sin datos de salud y lo audita", async () => {
    const vital = await control(orgA, ana, { temperatureC: "38,4", spo2: "97" }, "2026-12-08");
    const created = await evaluate(orgA.organizationId, "vitals.recorded", vital);
    expect(created).toHaveLength(1);
    alertId = created[0]!;

    const [alert] = await alertsOf(ana);
    expect(alert).toMatchObject({
      id: alertId,
      siteId: orgA.siteId,
      rule: "vital_out_of_range",
      windowKey: "2026-12-08",
      sourceType: "vital_sign",
      sourceId: vital,
      resolvedAt: null,
    });
    expect(alert!.detail).toEqual({
      items: [{ key: "temperatureC", value: 38.4, direction: "high" }],
    });

    const notifications = await owner
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.entityId, alertId));
    expect(notifications.map((row) => row.recipientUserId).sort()).toEqual(
      [orgA.master.userId, orgA.admin.userId].sort(),
    );
    for (const row of notifications) {
      expect(row).toMatchObject({
        type: "care_alert.created",
        title: "Nueva alerta del cuidado",
        link: `/pacientes/${ana}/controles#alertas`,
      });
      expect(`${row.title} ${row.body}`).not.toMatch(/38|temperatura|fiebre/i);
    }

    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, alertId));
    expect(audit).toMatchObject({
      action: "care_alert.created",
      entityType: "care_alert",
      actorUserId: null,
      metadata: { residentId: ana, rule: "vital_out_of_range", sourceType: "vital_sign" },
    });
  });

  it("no se duplica: el mismo evento otra vez ni otro control fuera de rango el mismo día", async () => {
    const again = await withSystemTenant(app, orgA.organizationId, async (tx) => {
      const [event] = await tx
        .select({ id: schema.careAlerts.sourceId })
        .from(schema.careAlerts)
        .where(eq(schema.careAlerts.id, alertId));
      return evaluateCareAlertEvent(tx, {
        organizationId: orgA.organizationId,
        type: "vitals.recorded",
        entityId: event!.id,
      });
    });
    expect(again).toEqual([]);
    const sameDay = await control(orgA, ana, { spo2: "88" }, "2026-12-08", "20:00");
    expect(await evaluate(orgA.organizationId, "vitals.recorded", sameDay)).toEqual([]);
    expect(await alertsOf(ana)).toHaveLength(1);
    const notifications = await owner
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.entityType, "care_alert"));
    expect(notifications.filter((row) => row.entityId === alertId)).toHaveLength(2);

    // Otro día es otra ventana: otra alerta.
    const nextDay = await control(orgA, ana, { spo2: "88" }, "2026-12-09");
    expect(await evaluate(orgA.organizationId, "vitals.recorded", nextDay)).toHaveLength(1);
    expect(await alertsOf(ana)).toHaveLength(2);
  });

  it("dos trabajos a la vez con el mismo control crean una sola alerta", async () => {
    const vital = await control(orgA, dora, { heartRate: "130" }, "2026-12-08");
    const results = await Promise.all([
      evaluate(orgA.organizationId, "vitals.recorded", vital),
      evaluate(orgA.organizationId, "vitals.recorded", vital),
    ]);
    expect(results.flat()).toHaveLength(1);
    expect(await alertsOf(dora)).toHaveLength(1);
  });

  it("un control en rango o uno anulado antes del trabajo no crean nada", async () => {
    const fine = await control(orgA, carlos, { temperatureC: "36,5", spo2: "96" }, "2026-12-08");
    expect(await evaluate(orgA.organizationId, "vitals.recorded", fine)).toEqual([]);
    const voided = await control(orgA, carlos, { temperatureC: "39" }, "2026-12-08");
    await withTenant(app, orgA.kinesiologist, (tx) =>
      voidVitalSign(tx, orgA.kinesiologist, voided, { voidReason: "Era de otro paciente" }),
    );
    expect(await evaluate(orgA.organizationId, "vitals.recorded", voided)).toEqual([]);
    expect(await alertsOf(carlos)).toEqual([]);
  });
});

describe("Baja de peso", () => {
  it("avisa al bajar 5 % del peso más alto de 30 días, y una sola vez en la ventana", async () => {
    const steps: [string, string, number][] = [
      ["60", "2026-11-12", 0],
      // 3,3 %: todavía no.
      ["58", "2026-11-25", 0],
      // 5,2 % respecto de 60: alerta.
      ["56,9", "2026-11-30", 1],
      // Sigue bajando, pero ya hay una alerta en la ventana.
      ["55", "2026-12-05", 0],
    ];
    for (const [kg, date, expected] of steps) {
      const vital = await control(orgA, beto, { weightKg: kg }, date);
      expect(await evaluate(orgA.organizationId, "vitals.recorded", vital), date).toHaveLength(
        expected,
      );
    }
    const alerts = await alertsOf(beto);
    expect(alerts).toEqual([
      expect.objectContaining({
        rule: "weight_loss",
        windowKey: "2026-11-30",
        detail: expect.objectContaining({ fromKg: 60, toKg: 56.9, percent: 5.2 }),
      }),
    ]);
  });
});

describe("Control anulado (revisión de R3)", () => {
  it("cierra la alerta que generó y no silencia una baja de peso real después", async () => {
    const fede = await resident(owner, orgA, { firstName: "Fede" });
    const first = await control(orgA, fede, { weightKg: "70" }, "2026-11-10");
    expect(await evaluate(orgA.organizationId, "vitals.recorded", first)).toHaveLength(0);
    // Error de carga: 50 en vez de 70.
    const typo = await control(orgA, fede, { weightKg: "50" }, "2026-11-15");
    const [alertId] = await evaluate(orgA.organizationId, "vitals.recorded", typo);
    expect(alertId).toBeDefined();

    // Lo anula quien lo cargó (un Profesional, que no revisa alertas): queda
    // el evento para el worker.
    await withTenant(app, orgA.kinesiologist, (tx) =>
      voidVitalSign(tx, orgA.kinesiologist, typo, { voidReason: "Error de carga" }),
    );
    const events = await owner
      .select({ type: schema.domainEvents.type })
      .from(schema.domainEvents)
      .where(eq(schema.domainEvents.entityId, typo));
    expect(events.map((event) => event.type)).toContain("vitals.voided");

    // El worker cierra la alerta: revisada por quien anuló, con la nota, y auditada.
    expect(await evaluate(orgA.organizationId, "vitals.voided", typo)).toEqual([alertId]);
    expect(await evaluate(orgA.organizationId, "vitals.voided", typo)).toEqual([]);
    const [closed] = await owner
      .select()
      .from(schema.careAlerts)
      .where(eq(schema.careAlerts.id, alertId!));
    expect(closed).toMatchObject({
      resolvedBy: orgA.kinesiologist.userId,
      resolutionNote: VOIDED_SOURCE_NOTE,
    });
    expect(closed!.resolvedAt).not.toBeNull();
    const audits = await owner
      .select({ action: schema.auditEvents.action })
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, alertId!),
          eq(schema.auditEvents.action, "care_alert.resolved"),
        ),
      );
    expect(audits).toHaveLength(1);

    // Dos semanas después baja de verdad (70 → 65, 7,1 %): hay alerta nueva.
    const real = await control(orgA, fede, { weightKg: "65" }, "2026-11-29");
    expect(await evaluate(orgA.organizationId, "vitals.recorded", real)).toHaveLength(1);
    const open = (await alertsOf(fede)).filter((alert) => alert.resolvedAt === null);
    expect(open).toEqual([
      expect.objectContaining({ rule: "weight_loss", windowKey: "2026-11-29" }),
    ]);
    // Se cierra para no cambiar las cuentas de las pruebas que siguen.
    await withTenant(app, orgA.admin, (tx) =>
      resolveAlert(
        tx,
        orgA.admin,
        open[0]!.id,
        resolveAlertSchema.parse({ resolutionNote: "Revisada (prueba)" }),
      ),
    );
  });
});

describe("Emergencias repetidas", () => {
  it("registrar una emergencia avisa al worker", async () => {
    const id = await emergency(orgA, carlos, "2026-11-10");
    const events = await owner
      .select()
      .from(schema.domainEvents)
      .where(eq(schema.domainEvents.entityId, id));
    expect(events).toEqual([
      expect.objectContaining({ type: "emergency.recorded", payload: { residentId: carlos } }),
    ]);
    expect(await evaluate(orgA.organizationId, "emergency.recorded", id)).toEqual([]);
  });

  it("avisa con la tercera en 30 días y no repite con la cuarta", async () => {
    const second = await emergency(orgA, carlos, "2026-11-20");
    expect(await evaluate(orgA.organizationId, "emergency.recorded", second)).toEqual([]);
    const third = await emergency(orgA, carlos, "2026-12-01");
    const created = await evaluate(orgA.organizationId, "emergency.recorded", third);
    expect(created).toHaveLength(1);
    const fourth = await emergency(orgA, carlos, "2026-12-03");
    expect(await evaluate(orgA.organizationId, "emergency.recorded", fourth)).toEqual([]);
    expect(await alertsOf(carlos)).toEqual([
      expect.objectContaining({
        rule: "repeated_emergencies",
        windowKey: "2026-12-01",
        sourceType: "emergency",
        sourceId: third,
        detail: { count: 3, days: 30 },
      }),
    ]);
  });
});

describe("Quién las ve y las revisa", () => {
  it("Master y Administración las ven; Profesional y Asistente, no", async () => {
    const forAdmin = await withTenant(app, orgA.admin, (tx) =>
      listResidentAlerts(tx, { residentId: ana }),
    );
    expect(forAdmin).toHaveLength(2);
    expect(await withTenant(app, orgA.master, (tx) => countOpenAlerts(tx, orgA.siteId))).toBe(5);
    const open = await withTenant(app, orgA.admin, (tx) =>
      listOpenAlerts(tx, { siteId: orgA.siteId, limit: 2 }),
    );
    expect(open).toHaveLength(2);
    expect(open[0]).toMatchObject({ firstName: expect.any(String), lastName: "Prueba" });
    for (const person of [orgA.kinesiologist, orgA.carer]) {
      expect(
        await withTenant(app, person, (tx) => listResidentAlerts(tx, { residentId: ana })),
      ).toEqual([]);
      expect(await withTenant(app, person, (tx) => countOpenAlerts(tx, orgA.siteId))).toBe(0);
    }
  });

  it("solo el sistema las crea; nadie las borra ni les cambia la regla", async () => {
    const [existing] = await alertsOf(ana);
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.insert(schema.careAlerts).values({
            organizationId: orgA.organizationId,
            siteId: orgA.siteId,
            residentId: ana,
            rule: "weight_loss",
            windowKey: "2026-12-01",
            sourceType: "vital_sign",
            sourceId: existing!.sourceId,
            detail: {},
          }),
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.delete(schema.careAlerts).where(eq(schema.careAlerts.id, existing!.id)),
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx
            .update(schema.careAlerts)
            .set({ rule: "weight_loss" })
            .where(eq(schema.careAlerts.id, existing!.id)),
        ),
      ),
    ).toBe("42501");
  });

  it("Profesional no puede marcarla como revisada; Administración sí, una vez y auditado", async () => {
    const [alert] = await alertsOf(dora);
    const note = resolveAlertSchema.parse({ resolutionNote: "Se avisó al médico de guardia" });
    expect(
      await domainError(
        withTenant(app, orgA.kinesiologist, (tx) =>
          resolveAlert(tx, orgA.kinesiologist, alert!.id, note),
        ),
      ),
    ).toBe("Esa alerta no existe o ya está revisada.");

    const result = await withTenant(app, orgA.admin, (tx) =>
      resolveAlert(tx, orgA.admin, alert!.id, note),
    );
    expect(result).toEqual({ residentId: dora });
    const [resolved] = await alertsOf(dora);
    expect(resolved).toMatchObject({
      resolvedBy: orgA.admin.userId,
      resolutionNote: "Se avisó al médico de guardia",
    });
    expect(resolved!.resolvedAt).toBeInstanceOf(Date);
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, alert!.id),
          eq(schema.auditEvents.action, "care_alert.resolved"),
        ),
      );
    expect(audit).toMatchObject({
      actorUserId: orgA.admin.userId,
      metadata: { residentId: dora, rule: "vital_out_of_range", withNote: true },
    });
    expect(
      await domainError(
        withTenant(app, orgA.master, (tx) =>
          resolveAlert(tx, orgA.master, alert!.id, { resolutionNote: null }),
        ),
      ),
    ).toBe("Esa alerta no existe o ya está revisada.");
    expect(await withTenant(app, orgA.master, (tx) => countOpenAlerts(tx, orgA.siteId))).toBe(4);
  });

  it("una residencia no ve ni revisa las alertas de otra, ni el worker las cruza", async () => {
    const [alert] = await alertsOf(ana);
    expect(
      await withTenant(app, orgB.admin, (tx) => listResidentAlerts(tx, { residentId: ana })),
    ).toEqual([]);
    expect(await withTenant(app, orgB.master, (tx) => countOpenAlerts(tx, orgA.siteId))).toBe(0);
    expect(
      await domainError(
        withTenant(app, orgB.admin, (tx) =>
          resolveAlert(tx, orgB.admin, alert!.id, { resolutionNote: null }),
        ),
      ),
    ).toBe("Esa alerta no existe o ya está revisada.");

    // Un evento de A procesado con la residencia B no encuentra el control.
    const vital = await control(orgA, ana, { temperatureC: "39" }, "2026-12-07");
    expect(await evaluate(orgB.organizationId, "vitals.recorded", vital)).toEqual([]);
    // Y la residencia B no puede colgarle una alerta a un paciente de A.
    expect(
      await pgErrorCode(
        withSystemTenant(app, orgB.organizationId, (tx) =>
          tx.insert(schema.careAlerts).values({
            organizationId: orgB.organizationId,
            siteId: orgB.siteId,
            residentId: ana,
            rule: "vital_out_of_range",
            windowKey: "2026-12-07",
            sourceType: "vital_sign",
            sourceId: vital,
            detail: {},
          }),
        ),
      ),
    ).toBe("23503");
    // Lo de B queda en B.
    const vitalB = await control(orgB, deB, { spo2: "85" }, "2026-12-08");
    expect(await evaluate(orgB.organizationId, "vitals.recorded", vitalB)).toHaveLength(1);
    expect(await withTenant(app, orgA.admin, (tx) => countOpenAlerts(tx, orgB.siteId))).toBe(0);
    expect(await withTenant(app, orgB.admin, (tx) => countOpenAlerts(tx, orgB.siteId))).toBe(1);
  });
});
