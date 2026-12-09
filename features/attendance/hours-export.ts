import { and, eq } from "drizzle-orm";

import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { PermissionKey } from "@/lib/auth/permissions";
import type { Database } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { addDays, localDateKey, toLocal } from "@/lib/time/zoned";

import {
  monthKey,
  monthRecordsWindow,
  monthSessions,
  summarizeByPerson,
  type Month,
  type PersonMonth,
} from "./history";
import { recordsBetween } from "./queries";

/*
 * Horas del mes en CSV para Excel (B3 del roadmap): una fila por persona,
 * una columna por día y el total del mes, con la misma cuenta que el
 * historial de fichaje (summarizeByPerson, docs/decisions/0025). Solo con
 * attendance.read; cada descarga queda en la auditoría.
 *
 * Para que Excel en español lo abra bien con doble clic: separador ";",
 * BOM UTF-8 (si no, los acentos salen mal), fechas dd/mm/aaaa, horas con
 * coma decimal y renglones CRLF.
 */

const SEPARATOR = ";";
const NEWLINE = "\r\n";
const BOM = "﻿";

/** "AAAA-MM-DD" → "dd/mm/aaaa". */
export function csvDate(day: string): string {
  const [year, month, date] = day.split("-");
  return `${date}/${month}/${year}`;
}

/**
 * Horas con dos decimales y coma: "8,50". Se redondea primero a minutos,
 * como el historial ("8 h 30 min"), así los dos dicen lo mismo.
 */
export function csvHours(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return (minutes / 60).toFixed(2).replace(".", ",");
}

/**
 * Un valor de texto para el CSV: entre comillas si hace falta y sin que
 * Excel lo tome como una fórmula (un nombre que empieza con "=" o "+").
 */
export function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Los días del mes, AAAA-MM-DD. */
function daysOfMonth(month: Month): string[] {
  const days: string[] = [];
  for (
    let day = { year: month.year, month: month.month, day: 1 };
    day.month === month.month;
    day = addDays(day, 1)
  ) {
    days.push(localDateKey(day));
  }
  return days;
}

/** El CSV del mes: encabezado, una fila por persona (por nombre) y los totales. */
export function buildHoursCsv(month: Month, people: readonly PersonMonth[]): string {
  const days = daysOfMonth(month);
  const header = ["Persona", ...days.map(csvDate), "Total horas", "Días", "Sin cerrar"];
  const rows = people.map((person) => [
    csvText(person.name),
    ...days.map((day) => {
      const ms = person.msByDay.get(day);
      return ms === undefined ? "" : csvHours(ms);
    }),
    csvHours(person.ms),
    String(person.days),
    String(person.gaps),
  ]);
  return BOM + [header, ...rows].map((row) => row.join(SEPARATOR)).join(NEWLINE) + NEWLINE;
}

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export type HoursCsvResult =
  | { ok: true; month: string; csv: string; people: PersonMonth[] }
  | { ok: false; status: 400 | 403 | 404; message: string };

/**
 * Valida el pedido, arma el CSV del mes con las estadías de la sede y
 * registra la descarga en la auditoría (el mes y cuántas personas, sin
 * nombres ni horas). 403 sin attendance.read; 400 si el mes no sirve.
 */
export async function prepareHoursCsv(
  db: Database,
  actor: TenantContext,
  permissions: ReadonlySet<PermissionKey>,
  input: { siteId: string; month: string | null; now?: Date },
): Promise<HoursCsvResult> {
  if (!permissions.has("attendance.read")) {
    return { ok: false, status: 403, message: "Sin permiso" };
  }
  const match = MONTH_PATTERN.exec(input.month ?? "");
  if (!match || match[1]! < "2000") {
    return { ok: false, status: 400, message: "El mes va como AAAA-MM, por ejemplo 2026-12." };
  }
  const month: Month = { year: Number(match[1]), month: Number(match[2]) };
  const now = input.now ?? new Date();

  return withTenant(db, actor, async (tx): Promise<HoursCsvResult> => {
    const [site] = await tx
      .select({ id: schema.sites.id, timezone: schema.sites.timezone })
      .from(schema.sites)
      .where(and(eq(schema.sites.id, input.siteId), eq(schema.sites.status, "active")));
    if (!site) return { ok: false, status: 404, message: "No encontrado" };
    const local = toLocal(now, site.timezone);
    if (monthKey(month) > monthKey({ year: local.year, month: local.month })) {
      return { ok: false, status: 400, message: "Ese mes todavía no empezó." };
    }

    const records = await recordsBetween(tx, {
      siteId: site.id,
      ...monthRecordsWindow(month, site.timezone, now),
    });
    const people = summarizeByPerson(
      monthSessions(records, { month, timeZone: site.timezone, now }),
    );
    await recordAudit(tx, actor, {
      action: "attendance.hours_exported",
      entityType: "site",
      entityId: site.id,
      siteId: site.id,
      metadata: { month: monthKey(month), people: people.length },
    });
    return { ok: true, month: monthKey(month), csv: buildHoursCsv(month, people), people };
  });
}
