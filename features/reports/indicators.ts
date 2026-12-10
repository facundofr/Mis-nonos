import { and, asc, count, eq, gte, isNull, lt, notInArray, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import type { PermissionKey } from "@/lib/auth/permissions";
import type { Database } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";

import {
  monthKey,
  monthRange,
  monthRecordsWindow,
  monthSessions,
  shiftMonth,
  summarizeByPerson,
  type Month,
} from "../attendance/history";
import { recordsBetween } from "../attendance/queries";
import { DISCHARGE_REASONS } from "../residents/schemas";

/*
 * Indicadores del mes para la dirección (B5 del roadmap,
 * docs/decisions/0031): solo números de la sede, nunca nombres ni datos de
 * pacientes. Solo con reports.read (Master y Administración).
 *
 * Cada número sale de una consulta con withTenant, así que la base sigue
 * aplicando las políticas de cada tabla (care.read para las evoluciones,
 * emergencies.manage para las emergencias, attendance.read para el
 * fichaje). Una sección sin ese permiso (por ejemplo, con el módulo del
 * cuidado apagado) vuelve null y no se muestra.
 */

export interface SpecialtyIndicator {
  specialtyId: string;
  name: string;
  /** Atenciones y evoluciones vigentes del mes (sin las anuladas). */
  evolutions: number;
  /** Pacientes distintos con al menos una. */
  residents: number;
}

export type DischargeReason = keyof typeof DISCHARGE_REASONS;

export interface MonthlyIndicators {
  month: string;
  evolutions: SpecialtyIndicator[] | null;
  emergencies: { total: number; transferred: number } | null;
  /** Pacientes con fecha de ingreso en el mes (sin borradores ni ingresos cancelados). */
  admissions: number;
  /** Egresos con fecha en el mes, por motivo. */
  discharges: { total: number; byReason: Record<DischargeReason, number> };
  staff: {
    /** Personas que ficharon (con alguna estadía que empieza en el mes). */
    people: number;
    /** Horas trabajadas: estadías cerradas o en curso, como el historial. */
    ms: number;
    /** Estadías con entrada y salida (o en curso). */
    sessions: number;
    /** Estadías sin entrada o sin salida. */
    gaps: number;
  } | null;
}

export type IndicatorsResult =
  { ok: true; indicators: MonthlyIndicators } | { ok: false; status: 403 | 404; message: string };

const dateKey = (month: Month) => `${monthKey(month)}-01`;

/** Los números del mes de la sede. */
export async function monthlyIndicators(
  db: Database,
  actor: TenantContext,
  permissions: ReadonlySet<PermissionKey>,
  input: { siteId: string; month: Month; now?: Date },
): Promise<IndicatorsResult> {
  if (!permissions.has("reports.read")) {
    return { ok: false, status: 403, message: "Sin permiso" };
  }
  const now = input.now ?? new Date();

  return withTenant(db, actor, async (tx): Promise<IndicatorsResult> => {
    const [site] = await tx
      .select({ id: schema.sites.id, timezone: schema.sites.timezone })
      .from(schema.sites)
      .where(and(eq(schema.sites.id, input.siteId), eq(schema.sites.status, "active")));
    if (!site) return { ok: false, status: 404, message: "No encontrado" };
    const { from, to } = monthRange(input.month, site.timezone);
    const firstDay = dateKey(input.month);
    const nextFirstDay = dateKey(shiftMonth(input.month, 1));

    const encounters = schema.careEncounters;
    const evolutions = permissions.has("care.read")
      ? (
          await tx
            .select({
              specialtyId: schema.specialties.id,
              name: schema.specialties.name,
              active: schema.specialties.active,
              evolutions: sql<number>`count(${encounters.id})::int`,
              residents: sql<number>`count(distinct ${encounters.residentId})::int`,
            })
            .from(schema.specialties)
            .leftJoin(
              encounters,
              and(
                eq(encounters.specialtyId, schema.specialties.id),
                eq(encounters.siteId, site.id),
                isNull(encounters.voidedAt),
                gte(encounters.occurredAt, from),
                lt(encounters.occurredAt, to),
              ),
            )
            .groupBy(schema.specialties.id)
            .orderBy(asc(schema.specialties.position), asc(schema.specialties.name))
        )
          // Las activas, aunque estén en cero; las desactivadas, solo si tuvieron.
          .filter((row) => row.active || row.evolutions > 0)
          .map(({ active: _active, ...row }) => row)
      : null;

    let emergencies: MonthlyIndicators["emergencies"] = null;
    if (permissions.has("emergencies.manage")) {
      const [row] = await tx
        .select({
          total: count(),
          transferred: sql<number>`count(*) filter (where ${schema.emergencies.transferred})::int`,
        })
        .from(schema.emergencies)
        .where(
          and(
            eq(schema.emergencies.siteId, site.id),
            gte(schema.emergencies.startedAt, from),
            lt(schema.emergencies.startedAt, to),
          ),
        );
      emergencies = { total: row?.total ?? 0, transferred: row?.transferred ?? 0 };
    }

    const [admitted] = await tx
      .select({ total: count() })
      .from(schema.residents)
      .where(
        and(
          eq(schema.residents.siteId, site.id),
          notInArray(schema.residents.status, ["admission_draft", "admission_cancelled"]),
          gte(schema.residents.admissionDate, firstDay),
          lt(schema.residents.admissionDate, nextFirstDay),
        ),
      );

    const dischargedRows = await tx
      .select({ reason: schema.residents.dischargeReason, total: count() })
      .from(schema.residents)
      .where(
        and(
          eq(schema.residents.siteId, site.id),
          eq(schema.residents.status, "discharged"),
          gte(schema.residents.dischargeDate, firstDay),
          lt(schema.residents.dischargeDate, nextFirstDay),
        ),
      )
      .groupBy(schema.residents.dischargeReason);
    const byReason = Object.fromEntries(
      Object.keys(DISCHARGE_REASONS).map((reason) => [reason, 0]),
    ) as Record<DischargeReason, number>;
    for (const row of dischargedRows) {
      if (row.reason && row.reason in byReason)
        byReason[row.reason as DischargeReason] += row.total;
    }

    let staff: MonthlyIndicators["staff"] = null;
    if (permissions.has("attendance.read")) {
      const records = await recordsBetween(tx, {
        siteId: site.id,
        ...monthRecordsWindow(input.month, site.timezone, now),
      });
      const sessions = monthSessions(records, {
        month: input.month,
        timeZone: site.timezone,
        now,
      });
      const people = summarizeByPerson(sessions);
      const gaps = people.reduce((sum, person) => sum + person.gaps, 0);
      staff = {
        people: people.length,
        ms: people.reduce((sum, person) => sum + person.ms, 0),
        sessions: sessions.length - gaps,
        gaps,
      };
    }

    return {
      ok: true,
      indicators: {
        month: monthKey(input.month),
        evolutions,
        emergencies,
        admissions: admitted?.total ?? 0,
        discharges: {
          total: dischargedRows.reduce((sum, row) => sum + row.total, 0),
          byReason,
        },
        staff,
      },
    };
  });
}
