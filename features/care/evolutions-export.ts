import { eq } from "drizzle-orm";
import { z } from "zod";

import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { PermissionKey } from "@/lib/auth/permissions";
import type { Database } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { fromLocal, toLocal } from "@/lib/time/zoned";

import { getResident, type ResidentRow } from "../residents/queries";
import { listResidentEncountersBetween, type EncounterRow } from "./queries";

/*
 * PDF del mes con las evoluciones de un paciente (D12 del roadmap), para las
 * auditorías de PAMI. Solo con care.export (Master y Administración): lo
 * verifica acá, con los permisos efectivos de la persona; la base además
 * exige care.read para leer las atenciones. Cada descarga queda en la
 * auditoría con el mes y la cantidad, nunca con el texto.
 *
 * La lógica vive acá (y no en la ruta) para poder probarla sin HTTP.
 */

/** El primer mes que se puede pedir. */
const FIRST_MONTH = "2000-01";

/** Cuántos meses ofrece el selector de la ficha: el actual y los anteriores. */
export const EXPORT_MONTHS = 12;

const pad = (value: number) => String(value).padStart(2, "0");

/** `?mes=AAAA-MM`: el formato y un rango razonable (el tope es el mes en curso de la sede). */
export const monthParamSchema = z
  .string("Elegí el mes.")
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes va como AAAA-MM, por ejemplo 2026-12.")
  .refine((value) => value >= FIRST_MONTH, "Ese mes es demasiado viejo.");

/** El mes en curso (AAAA-MM) en la zona horaria de la sede. */
export function currentMonth(now: Date, timeZone: string): string {
  const local = toLocal(now, timeZone);
  return `${local.year}-${pad(local.month)}`;
}

/** Del primer día del mes a las 00:00 al primero del siguiente, en la hora de la sede. */
export function monthBounds(month: string, timeZone: string): { from: Date; to: Date } {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const next = number === 12 ? { year: year + 1, month: 1 } : { year, month: number + 1 };
  return {
    from: fromLocal({ year, month: number, day: 1, hour: 0, minute: 0 }, timeZone),
    to: fromLocal({ ...next, day: 1, hour: 0, minute: 0 }, timeZone),
  };
}

const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

/** "2026-12" → "diciembre de 2026". */
export function monthLabel(month: string): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return `${MONTH_NAMES[number - 1]} de ${year}`;
}

/** El mes de una fecha de la sede (AAAA-MM-DD) y los anteriores, del más nuevo al más viejo. */
export function recentMonths(today: string, count = EXPORT_MONTHS): string[] {
  const [year, number] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, index) => {
    const offset = year * 12 + (number - 1) - index;
    return `${Math.floor(offset / 12)}-${pad((offset % 12) + 1)}`;
  });
}

export interface MonthlyEvolutionsReport {
  resident: ResidentRow;
  site: typeof schema.sites.$inferSelect;
  month: string;
  encounters: EncounterRow[];
}

export type MonthlyEvolutionsResult =
  | { ok: true; report: MonthlyEvolutionsReport }
  | { ok: false; status: 400 | 403 | 404; message: string };

const NOT_FOUND = { ok: false, status: 404, message: "No encontrado" } as const;

/**
 * Valida el pedido, lee las evoluciones vigentes del mes y registra la
 * descarga en la auditoría, en una transacción. Responde como la hoja de
 * derivación: 404 si el paciente no existe o es de otra residencia, 403 sin
 * permiso y 400 si el mes no sirve.
 */
export async function prepareMonthlyEvolutions(
  db: Database,
  actor: TenantContext,
  permissions: ReadonlySet<PermissionKey>,
  input: { residentId: string; month: string | null; now?: Date },
): Promise<MonthlyEvolutionsResult> {
  if (!z.uuid().safeParse(input.residentId).success) return NOT_FOUND;
  if (!permissions.has("care.export")) return { ok: false, status: 403, message: "Sin permiso" };
  const month = monthParamSchema.safeParse(input.month);
  if (!month.success) {
    return { ok: false, status: 400, message: month.error.issues[0]?.message ?? "Mes inválido" };
  }
  const now = input.now ?? new Date();

  return withTenant(db, actor, async (tx): Promise<MonthlyEvolutionsResult> => {
    const resident = await getResident(tx, input.residentId);
    if (!resident || ["admission_draft", "admission_cancelled"].includes(resident.status)) {
      return NOT_FOUND;
    }
    const [site] = await tx.select().from(schema.sites).where(eq(schema.sites.id, resident.siteId));
    if (!site) return NOT_FOUND;
    if (month.data > currentMonth(now, site.timezone)) {
      return { ok: false, status: 400, message: "Ese mes todavía no empezó." };
    }
    const { from, to } = monthBounds(month.data, site.timezone);
    const encounters = await listResidentEncountersBetween(tx, {
      residentId: resident.id,
      from,
      to,
    });
    await recordAudit(tx, actor, {
      action: "care.evolutions_pdf_generated",
      entityType: "resident",
      entityId: resident.id,
      siteId: resident.siteId,
      metadata: { month: month.data, evolutions: encounters.length },
    });
    return { ok: true, report: { resident, site, month: month.data, encounters } };
  });
}
