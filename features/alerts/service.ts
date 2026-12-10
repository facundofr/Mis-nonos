import { and, between, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";

import type { CareAlertRule } from "@/db/schema/care";
import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { Transaction } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";
import type { DomainEventJobData } from "@/lib/jobs/queues";

import { activeMembersWithRoles } from "../emergency/queries";
import { createNotifications } from "../notifications/service";
import { outOfRange } from "../vitals/ranges";
import {
  alertWindowKey,
  EMERGENCY_WINDOW_DAYS,
  outOfRangeDetail,
  quietRange,
  repeatedEmergencies,
  weightLoss,
  WEIGHT_WINDOW_DAYS,
} from "./rules";
import type { ResolveAlertInput } from "./schemas";

/*
 * Alertas por reglas (A4 del roadmap, docs/decisions/0034). Las crea el
 * worker, con withSystemTenant, cuando llega un evento vitals.recorded o
 * emergency.recorded; las marca como revisadas Master o Administración
 * desde la app. Sin "server-only": las usa el worker.
 */

const DAY_MS = 24 * 3600 * 1000;

/** Quiénes reciben las alertas: los que gestionan el cuidado. */
export const ALERT_RECIPIENT_ROLES = ["admin", "master"] as const;

interface AlertCandidate {
  organizationId: string;
  siteId: string;
  residentId: string;
  rule: CareAlertRule;
  at: Date;
  timeZone: string;
  sourceType: "vital_sign" | "emergency";
  sourceId: string;
  detail: Record<string, unknown>;
}

/**
 * Crea la alerta si no hay otra de la misma regla para el paciente en su
 * ventana, avisa a Master y Administración y lo audita. Devuelve el id de
 * la alerta nueva, o null si ya había una.
 */
async function tryCreateAlert(tx: Transaction, alert: AlertCandidate): Promise<string | null> {
  // Dos trabajos a la vez para el mismo paciente y regla se esperan: así
  // la ventana de silencio vale también entre fechas distintas.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`care_alert:${alert.residentId}:${alert.rule}`}, 0))`,
  );
  const range = quietRange(alert.rule, alert.at, alert.timeZone);
  const [existing] = await tx
    .select({ id: schema.careAlerts.id })
    .from(schema.careAlerts)
    .where(
      and(
        eq(schema.careAlerts.residentId, alert.residentId),
        eq(schema.careAlerts.rule, alert.rule),
        between(schema.careAlerts.windowKey, range.from, range.to),
        // Una alerta de un control anulado (un error de carga) no silencia
        // las que vienen después.
        sql`not exists (select 1 from vital_signs v where v.id = care_alerts.source_id and care_alerts.source_type = 'vital_sign' and v.voided_at is not null)`,
      ),
    )
    .limit(1);
  if (existing) return null;

  const [row] = await tx
    .insert(schema.careAlerts)
    .values({
      organizationId: alert.organizationId,
      siteId: alert.siteId,
      residentId: alert.residentId,
      rule: alert.rule,
      windowKey: alertWindowKey(alert.at, alert.timeZone),
      sourceType: alert.sourceType,
      sourceId: alert.sourceId,
      detail: alert.detail,
    })
    .onConflictDoNothing()
    .returning({ id: schema.careAlerts.id });
  if (!row) return null;

  const [resident] = await tx
    .select({ firstName: schema.residents.firstName, lastName: schema.residents.lastName })
    .from(schema.residents)
    .where(eq(schema.residents.id, alert.residentId));
  const recipients = await activeMembersWithRoles(tx, alert.organizationId, [
    ...ALERT_RECIPIENT_ROLES,
  ]);
  // Sin datos de salud en el aviso: quién y adónde ir (ahí rigen los permisos).
  await createNotifications(
    tx,
    alert.organizationId,
    recipients.map((recipient) => ({
      recipientUserId: recipient.userId,
      type: "care_alert.created",
      entityType: "care_alert",
      entityId: row.id,
      title: "Nueva alerta del cuidado",
      body: resident
        ? `Revisá la alerta de ${resident.firstName} ${resident.lastName}.`
        : "Revisá la alerta de un paciente.",
      link: `/pacientes/${alert.residentId}/controles#alertas`,
      dedupeKey: `care_alert:${row.id}:${recipient.userId}`,
    })),
  );
  await recordAudit(
    tx,
    { organizationId: alert.organizationId, userId: null },
    {
      action: "care_alert.created",
      entityType: "care_alert",
      entityId: row.id,
      siteId: alert.siteId,
      metadata: { residentId: alert.residentId, rule: alert.rule, sourceType: alert.sourceType },
    },
  );
  return row.id;
}

async function siteTimezone(tx: Transaction, siteId: string): Promise<string> {
  const [site] = await tx
    .select({ timezone: schema.sites.timezone })
    .from(schema.sites)
    .where(eq(schema.sites.id, siteId));
  if (!site) throw new Error("La sede de la alerta no existe.");
  return site.timezone;
}

/**
 * Un control nuevo: fuera de rango (una alerta por paciente y día) y, si
 * trae peso, la baja de 5 % en 30 días. Un control anulado antes de que
 * llegue el trabajo no dispara nada.
 */
export async function evaluateVitalSign(
  tx: Transaction,
  event: { organizationId: string; vitalSignId: string },
): Promise<string[]> {
  const [vital] = await tx
    .select()
    .from(schema.vitalSigns)
    .where(and(eq(schema.vitalSigns.id, event.vitalSignId), isNull(schema.vitalSigns.voidedAt)));
  if (!vital) return [];
  const timeZone = await siteTimezone(tx, vital.siteId);
  const base = {
    organizationId: event.organizationId,
    siteId: vital.siteId,
    residentId: vital.residentId,
    at: vital.measuredAt,
    timeZone,
    sourceType: "vital_sign" as const,
    sourceId: vital.id,
  };
  const created: string[] = [];

  const outside = outOfRangeDetail(outOfRange(vital));
  if (outside) {
    const id = await tryCreateAlert(tx, {
      ...base,
      rule: "vital_out_of_range",
      detail: { ...outside },
    });
    if (id) created.push(id);
  }

  if (vital.weightKg !== null) {
    const previous = await tx
      .select({ kg: schema.vitalSigns.weightKg, at: schema.vitalSigns.measuredAt })
      .from(schema.vitalSigns)
      .where(
        and(
          eq(schema.vitalSigns.residentId, vital.residentId),
          isNull(schema.vitalSigns.voidedAt),
          sql`${schema.vitalSigns.weightKg} is not null`,
          gte(
            schema.vitalSigns.measuredAt,
            new Date(vital.measuredAt.getTime() - WEIGHT_WINDOW_DAYS * DAY_MS),
          ),
          lt(schema.vitalSigns.measuredAt, vital.measuredAt),
        ),
      );
    const loss = weightLoss(
      { kg: vital.weightKg, at: vital.measuredAt },
      previous.flatMap((point) => (point.kg === null ? [] : [{ kg: point.kg, at: point.at }])),
    );
    if (loss) {
      const id = await tryCreateAlert(tx, { ...base, rule: "weight_loss", detail: { ...loss } });
      if (id) created.push(id);
    }
  }
  return created;
}

/** Una emergencia nueva: ¿van 3 o más en 30 días? */
export async function evaluateEmergency(
  tx: Transaction,
  event: { organizationId: string; emergencyId: string },
): Promise<string[]> {
  const [emergency] = await tx
    .select({
      id: schema.emergencies.id,
      siteId: schema.emergencies.siteId,
      residentId: schema.emergencies.residentId,
      startedAt: schema.emergencies.startedAt,
    })
    .from(schema.emergencies)
    .where(eq(schema.emergencies.id, event.emergencyId));
  if (!emergency) return [];
  // Todas las ventanas de 30 días que incluyen a esta emergencia.
  const window = EMERGENCY_WINDOW_DAYS * DAY_MS;
  const nearby = await tx
    .select({ startedAt: schema.emergencies.startedAt })
    .from(schema.emergencies)
    .where(
      and(
        eq(schema.emergencies.residentId, emergency.residentId),
        gte(schema.emergencies.startedAt, new Date(emergency.startedAt.getTime() - window)),
        lte(schema.emergencies.startedAt, new Date(emergency.startedAt.getTime() + window)),
      ),
    );
  const repeated = repeatedEmergencies(
    nearby.map((row) => row.startedAt),
    emergency.startedAt,
  );
  if (!repeated) return [];
  const timeZone = await siteTimezone(tx, emergency.siteId);
  const id = await tryCreateAlert(tx, {
    organizationId: event.organizationId,
    siteId: emergency.siteId,
    residentId: emergency.residentId,
    rule: "repeated_emergencies",
    at: repeated.at,
    timeZone,
    sourceType: "emergency",
    sourceId: emergency.id,
    detail: { count: repeated.count, days: repeated.days },
  });
  return id ? [id] : [];
}

/** Nota con la que se cierra la alerta de un control anulado. */
export const VOIDED_SOURCE_NOTE = "Se anuló el control que la generó.";

/**
 * Cierra las alertas abiertas que generó un control anulado: quedan
 * revisadas por quien lo anuló, con una nota, y en el registro de cambios.
 * Devuelve las alertas cerradas.
 */
async function closeAlertsOfVoidedVital(
  tx: Transaction,
  input: { organizationId: string; vitalSignId: string },
): Promise<string[]> {
  const [vital] = await tx
    .select({ voidedAt: schema.vitalSigns.voidedAt, voidedBy: schema.vitalSigns.voidedBy })
    .from(schema.vitalSigns)
    .where(eq(schema.vitalSigns.id, input.vitalSignId));
  if (!vital?.voidedAt || !vital.voidedBy) return [];
  const closed = await tx
    .update(schema.careAlerts)
    .set({ resolvedAt: new Date(), resolvedBy: vital.voidedBy, resolutionNote: VOIDED_SOURCE_NOTE })
    .where(
      and(
        eq(schema.careAlerts.sourceType, "vital_sign"),
        eq(schema.careAlerts.sourceId, input.vitalSignId),
        isNull(schema.careAlerts.resolvedAt),
      ),
    )
    .returning({
      id: schema.careAlerts.id,
      siteId: schema.careAlerts.siteId,
      residentId: schema.careAlerts.residentId,
      rule: schema.careAlerts.rule,
    });
  for (const alert of closed) {
    await recordAudit(
      tx,
      { organizationId: input.organizationId, userId: null },
      {
        action: "care_alert.resolved",
        entityType: "care_alert",
        entityId: alert.id,
        siteId: alert.siteId,
        metadata: { residentId: alert.residentId, rule: alert.rule, reason: "vital_voided" },
      },
    );
  }
  return closed.map((alert) => alert.id);
}

/** El trabajo de la cola alerts.evaluate: qué regla mirar según el evento. */
export function evaluateCareAlertEvent(
  tx: Transaction,
  event: Pick<DomainEventJobData, "organizationId" | "type" | "entityId">,
): Promise<string[]> {
  if (!event.entityId) return Promise.resolve([]);
  if (event.type === "vitals.recorded") {
    return evaluateVitalSign(tx, {
      organizationId: event.organizationId,
      vitalSignId: event.entityId,
    });
  }
  if (event.type === "vitals.voided") {
    return closeAlertsOfVoidedVital(tx, {
      organizationId: event.organizationId,
      vitalSignId: event.entityId,
    });
  }
  if (event.type === "emergency.recorded") {
    return evaluateEmergency(tx, {
      organizationId: event.organizationId,
      emergencyId: event.entityId,
    });
  }
  return Promise.resolve([]);
}

/** Master o Administración marcan la alerta como revisada (no se borra). */
export async function resolveAlert(
  tx: Transaction,
  actor: TenantContext,
  alertId: string,
  input: ResolveAlertInput,
): Promise<{ residentId: string }> {
  const note = input.resolutionNote;
  const [row] = await tx
    .update(schema.careAlerts)
    .set({ resolvedAt: new Date(), resolvedBy: actor.userId, resolutionNote: note })
    .where(and(eq(schema.careAlerts.id, alertId), isNull(schema.careAlerts.resolvedAt)))
    .returning({
      residentId: schema.careAlerts.residentId,
      siteId: schema.careAlerts.siteId,
      rule: schema.careAlerts.rule,
    });
  if (!row) throw new DomainError("Esa alerta no existe o ya está revisada.");
  await recordAudit(tx, actor, {
    action: "care_alert.resolved",
    entityType: "care_alert",
    entityId: alertId,
    siteId: row.siteId,
    metadata: { residentId: row.residentId, rule: row.rule, withNote: note !== null },
  });
  return { residentId: row.residentId };
}
