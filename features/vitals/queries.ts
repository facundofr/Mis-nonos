import { aliasedTable, and, desc, eq, gte, isNull } from "drizzle-orm";

import * as schema from "@/db/schema";
import type { Transaction } from "@/lib/db/client";

import type { VitalValues } from "./ranges";

/*
 * Lecturas de los controles de signos vitales (dentro de withTenant). La
 * base exige vitals.read: sin el permiso, devuelven listas vacías.
 */

export interface VitalSignRow extends VitalValues {
  id: string;
  residentId: string;
  measuredAt: Date;
  notes: string | null;
  createdBy: string;
  authorName: string;
  createdAt: Date;
  voidedAt: Date | null;
  voidReason: string | null;
  voidedByName: string | null;
}

const voider = aliasedTable(schema.users, "vital_voider");

/** Los controles de un paciente, del más nuevo al más viejo (también los anulados). */
export async function listVitalSigns(
  tx: Transaction,
  options: { residentId: string; limit?: number; since?: Date; validOnly?: boolean },
): Promise<VitalSignRow[]> {
  return tx
    .select({
      id: schema.vitalSigns.id,
      residentId: schema.vitalSigns.residentId,
      measuredAt: schema.vitalSigns.measuredAt,
      weightKg: schema.vitalSigns.weightKg,
      systolic: schema.vitalSigns.systolic,
      diastolic: schema.vitalSigns.diastolic,
      heartRate: schema.vitalSigns.heartRate,
      temperatureC: schema.vitalSigns.temperatureC,
      spo2: schema.vitalSigns.spo2,
      glucoseMgDl: schema.vitalSigns.glucoseMgDl,
      notes: schema.vitalSigns.notes,
      createdBy: schema.vitalSigns.createdBy,
      authorName: schema.users.name,
      createdAt: schema.vitalSigns.createdAt,
      voidedAt: schema.vitalSigns.voidedAt,
      voidReason: schema.vitalSigns.voidReason,
      voidedByName: voider.name,
    })
    .from(schema.vitalSigns)
    .innerJoin(schema.users, eq(schema.users.id, schema.vitalSigns.createdBy))
    .leftJoin(voider, eq(voider.id, schema.vitalSigns.voidedBy))
    .where(
      and(
        eq(schema.vitalSigns.residentId, options.residentId),
        options.since ? gte(schema.vitalSigns.measuredAt, options.since) : undefined,
        options.validOnly ? isNull(schema.vitalSigns.voidedAt) : undefined,
      ),
    )
    .orderBy(desc(schema.vitalSigns.measuredAt), desc(schema.vitalSigns.id))
    .limit(options.limit ?? 100);
}

export async function getVitalSign(
  tx: Transaction,
  vitalSignId: string,
): Promise<{ id: string; residentId: string; createdBy: string; voidedAt: Date | null } | null> {
  const [row] = await tx
    .select({
      id: schema.vitalSigns.id,
      residentId: schema.vitalSigns.residentId,
      createdBy: schema.vitalSigns.createdBy,
      voidedAt: schema.vitalSigns.voidedAt,
    })
    .from(schema.vitalSigns)
    .where(eq(schema.vitalSigns.id, vitalSignId));
  return row ?? null;
}
