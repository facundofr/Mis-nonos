import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";

import type { CareAlertRule } from "@/db/schema/care";
import * as schema from "@/db/schema";
import type { Transaction } from "@/lib/db/client";

/*
 * Lecturas de las alertas del cuidado (dentro de withTenant). La base solo
 * se las muestra a quien gestiona el cuidado (care.manage): para el resto,
 * listas vacías y cero.
 */

export interface CareAlertRow {
  id: string;
  residentId: string;
  rule: CareAlertRule;
  windowKey: string;
  detail: Record<string, unknown>;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedByName: string | null;
  resolutionNote: string | null;
}

/** Las alertas de un paciente: primero las abiertas, después las revisadas más nuevas. */
export function listResidentAlerts(
  tx: Transaction,
  options: { residentId: string; limit?: number },
): Promise<CareAlertRow[]> {
  return tx
    .select({
      id: schema.careAlerts.id,
      residentId: schema.careAlerts.residentId,
      rule: schema.careAlerts.rule,
      windowKey: schema.careAlerts.windowKey,
      detail: schema.careAlerts.detail,
      createdAt: schema.careAlerts.createdAt,
      resolvedAt: schema.careAlerts.resolvedAt,
      resolvedByName: schema.users.name,
      resolutionNote: schema.careAlerts.resolutionNote,
    })
    .from(schema.careAlerts)
    .leftJoin(schema.users, eq(schema.users.id, schema.careAlerts.resolvedBy))
    .where(eq(schema.careAlerts.residentId, options.residentId))
    .orderBy(
      sql`${schema.careAlerts.resolvedAt} is not null`,
      desc(schema.careAlerts.createdAt),
      desc(schema.careAlerts.id),
    )
    .limit(options.limit ?? 30);
}

export interface OpenAlertRow {
  id: string;
  residentId: string;
  rule: CareAlertRule;
  createdAt: Date;
  firstName: string;
  lastName: string;
}

/** Alertas abiertas de la sede, de la más vieja a la más nueva (Tareas del turno). */
export function listOpenAlerts(
  tx: Transaction,
  options: { siteId: string; limit?: number },
): Promise<OpenAlertRow[]> {
  return tx
    .select({
      id: schema.careAlerts.id,
      residentId: schema.careAlerts.residentId,
      rule: schema.careAlerts.rule,
      createdAt: schema.careAlerts.createdAt,
      firstName: schema.residents.firstName,
      lastName: schema.residents.lastName,
    })
    .from(schema.careAlerts)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.careAlerts.residentId))
    .where(and(eq(schema.careAlerts.siteId, options.siteId), isNull(schema.careAlerts.resolvedAt)))
    .orderBy(asc(schema.careAlerts.createdAt), asc(schema.careAlerts.id))
    .limit(options.limit ?? 20);
}

/** Cuántas alertas abiertas hay en la sede (con count, sin traer la lista). */
export async function countOpenAlerts(tx: Transaction, siteId: string): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(schema.careAlerts)
    .where(and(eq(schema.careAlerts.siteId, siteId), isNull(schema.careAlerts.resolvedAt)));
  return row?.value ?? 0;
}
