import { and, eq, inArray } from "drizzle-orm";

import * as schema from "@/db/schema";
import type { Transaction } from "@/lib/db/client";
import { startOfLocalWeek } from "@/lib/time/zoned";

import { usersWithAssignments } from "../care-team/queries";
import { findWorkSite, type SiteRow } from "../organizations/queries";
import { roundProgress, weeklyRound, weekSummaryBySpecialty } from "./queries";

/*
 * Recordatorios de la ronda de evoluciones (D13 del roadmap). Corren en el
 * worker, dentro de withSystemTenant (una residencia por vez). Solo calculan
 * a quién avisar y cuántos faltan: nunca devuelven datos de pacientes.
 */

interface MemberRow {
  userId: string;
  name: string;
  email: string;
  siteId: string | null;
  specialtyId: string | null;
  specialtyName: string | null;
  specialtyActive: boolean | null;
}

/** Personas activas de la residencia con alguno de estos roles, con su sede y especialidad. */
async function activeMembers(tx: Transaction, roleKeys: string[]): Promise<MemberRow[]> {
  return tx
    .select({
      userId: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      siteId: schema.organizationMemberships.siteId,
      specialtyId: schema.organizationMemberships.specialtyId,
      specialtyName: schema.specialties.name,
      specialtyActive: schema.specialties.active,
    })
    .from(schema.organizationMemberships)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.organizationMemberships.roleId))
    .innerJoin(schema.users, eq(schema.users.id, schema.organizationMemberships.userId))
    .leftJoin(
      schema.specialties,
      eq(schema.specialties.id, schema.organizationMemberships.specialtyId),
    )
    .where(
      and(eq(schema.organizationMemberships.status, "active"), inArray(schema.roles.key, roleKeys)),
    );
}

/** La sede de trabajo de cada membresía, una consulta por sede. */
function siteFinder(tx: Transaction) {
  const cache = new Map<string, Promise<SiteRow | null>>();
  return (siteId: string | null) => {
    const key = siteId ?? "";
    let site = cache.get(key);
    if (!site) {
      site = findWorkSite(tx, siteId);
      cache.set(key, site);
    }
    return site;
  };
}

export interface Recipient {
  userId: string;
  name: string;
  email: string;
}

export interface RoundReminder extends Recipient {
  /** Lunes de la semana en curso (AAAA-MM-DD), en la hora de la sede. */
  weekStart: string;
  specialtyName: string;
  /** Pacientes en la residencia sin evolución de la especialidad desde el lunes. */
  pending: number;
  total: number;
}

/**
 * Jueves: a cada Profesional con especialidad activa al que le faltan
 * evoluciones de la semana. Es la misma cuenta que la ronda («Te faltan esta
 * semana»): los pacientes en la residencia sin una atención vigente de la
 * especialidad desde el lunes, la haya escrito quien sea.
 */
export async function pendingRoundReminders(tx: Transaction, now: Date): Promise<RoundReminder[]> {
  const members = await activeMembers(tx, ["profesional"]);
  const assigned = await usersWithAssignments(tx);
  const siteOf = siteFinder(tx);
  const rounds = new Map<string, { weekStart: string; pending: number; total: number }>();
  const reminders: RoundReminder[] = [];
  for (const member of members) {
    if (!member.specialtyId || !member.specialtyName || !member.specialtyActive) continue;
    const site = await siteOf(member.siteId);
    if (!site) continue;
    // Con pacientes asignados (B1, 0035), la ronda es propia; sin, la de la especialidad.
    const own = assigned.has(member.userId);
    const key = `${site.id}:${member.specialtyId}${own ? `:${member.userId}` : ""}`;
    let round = rounds.get(key);
    if (!round) {
      const week = startOfLocalWeek(now, site.timezone);
      const rows = await weeklyRound(tx, {
        siteId: site.id,
        specialtyId: member.specialtyId,
        weekStart: week.at,
        assignedTo: member.userId,
      });
      const progress = roundProgress(rows);
      round = {
        weekStart: week.date,
        pending: progress.total - progress.done,
        total: progress.total,
      };
      rounds.set(key, round);
    }
    if (round.pending === 0) continue;
    reminders.push({
      userId: member.userId,
      name: member.name,
      email: member.email,
      specialtyName: member.specialtyName,
      ...round,
    });
  }
  return reminders;
}

export interface WeekSummaryReminder extends Recipient {
  /** Lunes de la semana que se resume (la anterior), en la hora de la sede. */
  weekStart: string;
  siteName: string;
  /** Pacientes en la residencia hoy. */
  residents: number;
  /** Cuántos pacientes quedaron sin evolución en cada especialidad. */
  rows: { specialtyName: string; missing: number }[];
}

/**
 * Lunes: a Master y Administración, cuántos pacientes quedaron sin
 * evolución en cada especialidad la semana anterior (de lunes a domingo).
 * Las especialidades son las del resumen de la semana (las que tienen
 * profesionales con cuenta o evoluciones). Sin especialidades ni pacientes,
 * no hay resumen.
 */
export async function lastWeekSummaries(
  tx: Transaction,
  now: Date,
): Promise<WeekSummaryReminder[]> {
  const members = await activeMembers(tx, ["master", "admin"]);
  const siteOf = siteFinder(tx);
  const summaries = new Map<string, Omit<WeekSummaryReminder, keyof Recipient> | null>();
  const reminders: WeekSummaryReminder[] = [];
  for (const member of members) {
    const site = await siteOf(member.siteId);
    if (!site) continue;
    let summary = summaries.get(site.id);
    if (summary === undefined) {
      const current = startOfLocalWeek(now, site.timezone);
      // Un instante antes del lunes en curso ya es la semana anterior.
      const previous = startOfLocalWeek(new Date(current.at.getTime() - 1), site.timezone);
      const week = await weekSummaryBySpecialty(tx, {
        siteId: site.id,
        weekStart: previous.at,
        weekEnd: current.at,
      });
      summary =
        week.residents === 0 || week.rows.length === 0
          ? null
          : {
              weekStart: previous.date,
              siteName: site.name,
              residents: week.residents,
              rows: week.rows.map((row) => ({
                specialtyName: row.name,
                missing: Math.max(0, week.residents - row.done),
              })),
            };
      summaries.set(site.id, summary);
    }
    if (!summary) continue;
    reminders.push({ userId: member.userId, name: member.name, email: member.email, ...summary });
  }
  return reminders;
}
