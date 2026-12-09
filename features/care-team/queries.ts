import { and, asc, count, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";

import * as schema from "@/db/schema";
import type { Transaction } from "@/lib/db/client";

/*
 * Equipo tratante (B1 del roadmap, docs/decisions/0035). Lecturas dentro de
 * withTenant: la base exige care.read para verlo.
 */

export interface CareTeamRow {
  id: string;
  userId: string;
  name: string;
  specialtyName: string;
  createdAt: Date;
}

/** Quiénes atienden hoy al paciente, por especialidad y nombre. */
export function listCareTeam(tx: Transaction, residentId: string): Promise<CareTeamRow[]> {
  return tx
    .select({
      id: schema.careTeam.id,
      userId: schema.careTeam.userId,
      name: schema.users.name,
      specialtyName: schema.specialties.name,
      createdAt: schema.careTeam.createdAt,
    })
    .from(schema.careTeam)
    .innerJoin(schema.users, eq(schema.users.id, schema.careTeam.userId))
    .innerJoin(schema.specialties, eq(schema.specialties.id, schema.careTeam.specialtyId))
    .where(and(eq(schema.careTeam.residentId, residentId), isNull(schema.careTeam.endedAt)))
    .orderBy(asc(schema.specialties.name), asc(schema.users.name));
}

export interface CareTeamCandidate {
  userId: string;
  name: string;
  specialtyId: string;
  specialtyName: string;
}

/**
 * A quiénes se puede sumar al equipo: Profesionales activos de la residencia
 * con una especialidad activa (las cuentas internas de 0026). Los
 * profesionales externos del catálogo no tienen cuenta y no entran (0035).
 */
export function careTeamCandidates(tx: Transaction): Promise<CareTeamCandidate[]> {
  return tx
    .select({
      userId: schema.users.id,
      name: schema.users.name,
      specialtyId: schema.specialties.id,
      specialtyName: schema.specialties.name,
    })
    .from(schema.organizationMemberships)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.organizationMemberships.roleId))
    .innerJoin(schema.users, eq(schema.users.id, schema.organizationMemberships.userId))
    .innerJoin(
      schema.specialties,
      eq(schema.specialties.id, schema.organizationMemberships.specialtyId),
    )
    .where(
      and(
        sql`${schema.organizationMemberships.organizationId} = (select app.current_org_id())`,
        eq(schema.organizationMemberships.status, "active"),
        eq(schema.roles.key, "profesional"),
        eq(schema.specialties.active, true),
      ),
    )
    .orderBy(asc(schema.specialties.name), asc(schema.users.name));
}

/**
 * La condición de la ronda (B1): si la persona tiene pacientes asignados que
 * están en la residencia o internados fuera, solo esos; si no, todos. La usan
 * la ronda, el conteo de Inicio y el recordatorio de los jueves, así los
 * tres cuentan lo mismo. Va dentro de una consulta sobre `residents`.
 */
export function inMyRound(userId: string): SQL {
  return sql`(not exists (
      select 1 from care_team ct
      join residents r on r.id = ct.resident_id
      where ct.user_id = ${userId}
        and ct.ended_at is null
        and r.site_id = ${schema.residents.siteId}
        and r.status in ('active', 'hospitalized')
    ) or exists (
      select 1 from care_team ct
      where ct.user_id = ${userId}
        and ct.ended_at is null
        and ct.resident_id = ${schema.residents.id}
    ))`;
}

/** Cuántos pacientes en la residencia (o internados fuera) tiene asignados la persona en la sede. */
export async function countMyAssignments(
  tx: Transaction,
  options: { userId: string; siteId: string },
): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(schema.careTeam)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.careTeam.residentId))
    .where(
      and(
        eq(schema.careTeam.userId, options.userId),
        isNull(schema.careTeam.endedAt),
        eq(schema.residents.siteId, options.siteId),
        inArray(schema.residents.status, ["active", "hospitalized"]),
      ),
    );
  return row?.value ?? 0;
}

/** Quiénes tienen alguna asignación vigente (para agrupar los recordatorios). */
export async function usersWithAssignments(tx: Transaction): Promise<Set<string>> {
  const rows = await tx
    .selectDistinct({ userId: schema.careTeam.userId })
    .from(schema.careTeam)
    .where(isNull(schema.careTeam.endedAt));
  return new Set(rows.map((row) => row.userId));
}
