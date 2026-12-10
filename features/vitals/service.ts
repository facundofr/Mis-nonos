import { and, eq, isNull, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { Transaction } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { CONCURRENT_CHANGE_MESSAGE, DomainError } from "@/lib/errors";
import { emitDomainEvent } from "@/lib/events";

import { localInstant } from "../care/service";
import { measuredKeys } from "./ranges";
import type { VitalSignInput, VoidVitalSignInput } from "./schemas";

/*
 * Controles de signos vitales (B2 del roadmap, docs/decisions/0033):
 * - se cargan sobre un paciente activo o internado fuera, y no pueden ser
 *   futuros;
 * - no se corrigen: se anulan con motivo; anula quien lo cargó o quien
 *   gestiona el cuidado (como las atenciones, 0026);
 * - cada alta avisa al worker (evento vitals.recorded) para revisar las
 *   reglas de alerta (A4).
 * La auditoría dice qué medidas se tomaron, nunca los valores.
 */

/** Margen para el reloj del teléfono: hasta 5 minutos "en el futuro". */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

export async function recordVitalSign(
  tx: Transaction,
  actor: TenantContext,
  input: VitalSignInput & { residentId: string; clientRequestId?: string | null },
  now = new Date(),
): Promise<string> {
  const [resident] = await tx
    .select({
      status: schema.residents.status,
      siteId: schema.residents.siteId,
      timezone: schema.sites.timezone,
    })
    .from(schema.residents)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.residents.siteId))
    .where(eq(schema.residents.id, input.residentId));
  if (!resident || !["active", "hospitalized"].includes(resident.status)) {
    throw new DomainError("Ese paciente no está activo: no se le pueden cargar controles.");
  }
  const measuredAt = localInstant(input.measuredDate, input.measuredTime, resident.timezone);
  if (measuredAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new DomainError("La fecha y hora no pueden ser futuras.", "measuredTime");
  }

  const [row] = await tx
    .insert(schema.vitalSigns)
    .values({
      organizationId: actor.organizationId,
      siteId: resident.siteId,
      residentId: input.residentId,
      measuredAt,
      weightKg: input.weightKg,
      systolic: input.systolic,
      diastolic: input.diastolic,
      heartRate: input.heartRate,
      temperatureC: input.temperatureC,
      spo2: input.spo2,
      glucoseMgDl: input.glucoseMgDl,
      notes: input.notes,
      createdBy: actor.userId,
      clientRequestId: input.clientRequestId ?? null,
    })
    .onConflictDoNothing({
      target: [schema.vitalSigns.organizationId, schema.vitalSigns.clientRequestId],
      where: sql`${schema.vitalSigns.clientRequestId} is not null`,
    })
    .returning({ id: schema.vitalSigns.id });
  if (!row) {
    // El mismo formulario ya se guardó (un reintento): no se duplica.
    if (!input.clientRequestId) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
    const [existing] = await tx
      .select({ id: schema.vitalSigns.id })
      .from(schema.vitalSigns)
      .where(eq(schema.vitalSigns.clientRequestId, input.clientRequestId));
    if (!existing) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
    return existing.id;
  }
  await recordAudit(tx, actor, {
    action: "vitals.recorded",
    entityType: "vital_sign",
    entityId: row.id,
    siteId: resident.siteId,
    metadata: { residentId: input.residentId, medidas: measuredKeys(input) },
  });
  // Solo identificadores: el worker lee el control con withSystemTenant.
  await emitDomainEvent(tx, actor, {
    type: "vitals.recorded",
    entityType: "vital_sign",
    entityId: row.id,
    siteId: resident.siteId,
    payload: { residentId: input.residentId },
  });
  return row.id;
}

/** ¿Quien actúa gestiona el cuidado? (la misma función que usan las políticas). */
async function canManageCare(tx: Transaction): Promise<boolean> {
  const result = await tx.execute<{ allowed: boolean }>(
    sql`select app.current_user_can('care.manage') as allowed`,
  );
  return result.rows[0]?.allowed === true;
}

export async function voidVitalSign(
  tx: Transaction,
  actor: TenantContext,
  vitalSignId: string,
  input: VoidVitalSignInput,
): Promise<{ residentId: string }> {
  const [current] = await tx
    .select({ createdBy: schema.vitalSigns.createdBy, voidedAt: schema.vitalSigns.voidedAt })
    .from(schema.vitalSigns)
    .where(eq(schema.vitalSigns.id, vitalSignId));
  if (!current || current.voidedAt) {
    throw new DomainError("Ese control no existe o ya está anulado.");
  }
  if (current.createdBy !== actor.userId && !(await canManageCare(tx))) {
    throw new DomainError("Solo lo puede anular quien lo cargó o Administración.");
  }
  const [row] = await tx
    .update(schema.vitalSigns)
    .set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: input.voidReason })
    .where(and(eq(schema.vitalSigns.id, vitalSignId), isNull(schema.vitalSigns.voidedAt)))
    .returning({ siteId: schema.vitalSigns.siteId, residentId: schema.vitalSigns.residentId });
  if (!row) throw new DomainError("Ese control no existe o ya está anulado.");
  await recordAudit(tx, actor, {
    action: "vitals.voided",
    entityType: "vital_sign",
    entityId: vitalSignId,
    siteId: row.siteId,
    metadata: { residentId: row.residentId },
  });
  // El worker cierra las alertas que generó este control (0034): quien anula
  // puede ser un Profesional, que no revisa alertas.
  await emitDomainEvent(tx, actor, {
    type: "vitals.voided",
    entityType: "vital_sign",
    entityId: vitalSignId,
    siteId: row.siteId,
    payload: { residentId: row.residentId },
  });
  return { residentId: row.residentId };
}
