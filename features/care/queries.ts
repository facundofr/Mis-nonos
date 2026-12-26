import {
  aliasedTable,
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  max,
  or,
  sql,
} from "drizzle-orm";

import * as schema from "@/db/schema";
import type { Transaction } from "@/lib/db/client";

/*
 * Lecturas del seguimiento del cuidado (dentro de withTenant). La base
 * además exige care.read o emergencies.manage en sus políticas: sin el
 * permiso, estas consultas devuelven listas vacías.
 */

export interface SpecialtyRow {
  id: string;
  name: string;
  active: boolean;
  professionals: number;
  lastEncounterAt: Date | null;
}

export async function listSpecialties(
  tx: Transaction,
  options: { activeOnly?: boolean } = {},
): Promise<SpecialtyRow[]> {
  const professionalsCount = tx
    .select({ specialtyId: schema.professionals.specialtyId, total: count().as("total") })
    .from(schema.professionals)
    .where(eq(schema.professionals.active, true))
    .groupBy(schema.professionals.specialtyId)
    .as("professionals_count");
  const lastEncounter = tx
    .select({
      specialtyId: schema.careEncounters.specialtyId,
      last: max(schema.careEncounters.occurredAt).as("last"),
    })
    .from(schema.careEncounters)
    .where(isNull(schema.careEncounters.voidedAt))
    .groupBy(schema.careEncounters.specialtyId)
    .as("last_encounter");
  const rows = await tx
    .select({
      id: schema.specialties.id,
      name: schema.specialties.name,
      active: schema.specialties.active,
      professionals: sql<number>`coalesce(${professionalsCount.total}, 0)::int`,
      lastEncounterAt: lastEncounter.last,
    })
    .from(schema.specialties)
    .leftJoin(professionalsCount, eq(professionalsCount.specialtyId, schema.specialties.id))
    .leftJoin(lastEncounter, eq(lastEncounter.specialtyId, schema.specialties.id))
    .where(options.activeOnly ? eq(schema.specialties.active, true) : undefined)
    .orderBy(
      desc(schema.specialties.active),
      asc(schema.specialties.position),
      asc(schema.specialties.name),
    );
  return rows.map((row) => ({
    ...row,
    lastEncounterAt: row.lastEncounterAt ? new Date(row.lastEncounterAt) : null,
  }));
}

/**
 * Las especialidades para elegir en un formulario: las activas, y también
 * `keep` aunque esté desactivada (la que ya tenía la persona).
 */
export async function specialtyOptions(
  tx: Transaction,
  keep: string | null = null,
): Promise<{ id: string; name: string }[]> {
  const rows = await tx
    .select({
      id: schema.specialties.id,
      name: schema.specialties.name,
      active: schema.specialties.active,
    })
    .from(schema.specialties)
    .orderBy(asc(schema.specialties.position), asc(schema.specialties.name));
  return rows
    .filter((row) => row.active || row.id === keep)
    .map((row) => ({ id: row.id, name: row.name }));
}

export async function getSpecialty(tx: Transaction, specialtyId: string) {
  const [row] = await tx
    .select({
      id: schema.specialties.id,
      name: schema.specialties.name,
      active: schema.specialties.active,
    })
    .from(schema.specialties)
    .where(eq(schema.specialties.id, specialtyId));
  return row ?? null;
}

// Frases frecuentes (D14 del roadmap) -------------------------------------

export interface SnippetRow {
  id: string;
  specialtyId: string;
  text: string;
  active: boolean;
}

/** Las frases de una especialidad, en su orden (para Configuración: también las inactivas). */
export async function listSnippets(
  tx: Transaction,
  options: { specialtyId: string; activeOnly?: boolean },
): Promise<SnippetRow[]> {
  return tx
    .select({
      id: schema.evolutionSnippets.id,
      specialtyId: schema.evolutionSnippets.specialtyId,
      text: schema.evolutionSnippets.text,
      active: schema.evolutionSnippets.active,
    })
    .from(schema.evolutionSnippets)
    .where(
      and(
        eq(schema.evolutionSnippets.specialtyId, options.specialtyId),
        options.activeOnly ? eq(schema.evolutionSnippets.active, true) : undefined,
      ),
    )
    .orderBy(asc(schema.evolutionSnippets.position), asc(schema.evolutionSnippets.createdAt));
}

/** Cuántas frases activas tiene cada especialidad (el resumen de Configuración). */
export async function countActiveSnippets(
  tx: Transaction,
): Promise<{ snippets: number; specialties: number }> {
  const [row] = await tx
    .select({
      snippets: count(),
      specialties: sql<number>`count(distinct ${schema.evolutionSnippets.specialtyId})::int`,
    })
    .from(schema.evolutionSnippets)
    .where(eq(schema.evolutionSnippets.active, true));
  return { snippets: row?.snippets ?? 0, specialties: row?.specialties ?? 0 };
}

export interface ProfessionalRow {
  id: string;
  name: string;
  kind: string;
  specialtyId: string;
  specialtyName: string;
  licenseNumber: string | null;
  phone: string | null;
  institution: string | null;
  notes: string | null;
  active: boolean;
}

export async function listProfessionals(
  tx: Transaction,
  options: { activeOnly?: boolean; specialtyId?: string } = {},
): Promise<ProfessionalRow[]> {
  return tx
    .select({
      id: schema.professionals.id,
      name: schema.professionals.name,
      kind: schema.professionals.kind,
      specialtyId: schema.professionals.specialtyId,
      specialtyName: schema.specialties.name,
      licenseNumber: schema.professionals.licenseNumber,
      phone: schema.professionals.phone,
      institution: schema.professionals.institution,
      notes: schema.professionals.notes,
      active: schema.professionals.active,
    })
    .from(schema.professionals)
    .innerJoin(schema.specialties, eq(schema.specialties.id, schema.professionals.specialtyId))
    .where(
      and(
        options.activeOnly ? eq(schema.professionals.active, true) : undefined,
        options.specialtyId ? eq(schema.professionals.specialtyId, options.specialtyId) : undefined,
      ),
    )
    .orderBy(
      desc(schema.professionals.active),
      asc(schema.specialties.position),
      asc(schema.professionals.name),
    );
}

export async function getProfessional(
  tx: Transaction,
  professionalId: string,
): Promise<ProfessionalRow | null> {
  const rows = await tx
    .select({
      id: schema.professionals.id,
      name: schema.professionals.name,
      kind: schema.professionals.kind,
      specialtyId: schema.professionals.specialtyId,
      specialtyName: schema.specialties.name,
      licenseNumber: schema.professionals.licenseNumber,
      phone: schema.professionals.phone,
      institution: schema.professionals.institution,
      notes: schema.professionals.notes,
      active: schema.professionals.active,
    })
    .from(schema.professionals)
    .innerJoin(schema.specialties, eq(schema.specialties.id, schema.professionals.specialtyId))
    .where(eq(schema.professionals.id, professionalId));
  return rows[0] ?? null;
}

export interface EncounterRow {
  id: string;
  residentId: string;
  residentFirstName: string;
  residentLastName: string;
  residentRoom: string | null;
  specialtyId: string;
  specialtyName: string;
  professionalId: string | null;
  professionalName: string | null;
  occurredAt: Date;
  location: string;
  reason: string;
  notes: string | null;
  instructions: string | null;
  nextControlOn: string | null;
  createdBy: string;
  authorName: string;
  /** La profesión de quien la registró, si es Profesional (0021). */
  authorProfession: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidReason: string | null;
  voidedByName: string | null;
}

const voider = aliasedTable(schema.users, "voider");
const authorMembership = aliasedTable(schema.organizationMemberships, "author_membership");

function selectEncounters(tx: Transaction) {
  return tx
    .select({
      id: schema.careEncounters.id,
      residentId: schema.careEncounters.residentId,
      residentFirstName: schema.residents.firstName,
      residentLastName: schema.residents.lastName,
      residentRoom: schema.residents.roomLabel,
      specialtyId: schema.careEncounters.specialtyId,
      specialtyName: schema.specialties.name,
      professionalId: schema.careEncounters.professionalId,
      professionalName: schema.professionals.name,
      occurredAt: schema.careEncounters.occurredAt,
      location: schema.careEncounters.location,
      reason: schema.careEncounters.reason,
      notes: schema.careEncounters.notes,
      instructions: schema.careEncounters.instructions,
      nextControlOn: schema.careEncounters.nextControlOn,
      createdBy: schema.careEncounters.createdBy,
      authorName: schema.users.name,
      authorProfession: authorMembership.profession,
      createdAt: schema.careEncounters.createdAt,
      voidedAt: schema.careEncounters.voidedAt,
      voidReason: schema.careEncounters.voidReason,
      voidedByName: voider.name,
    })
    .from(schema.careEncounters)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.careEncounters.residentId))
    .innerJoin(schema.specialties, eq(schema.specialties.id, schema.careEncounters.specialtyId))
    .innerJoin(schema.users, eq(schema.users.id, schema.careEncounters.createdBy))
    .leftJoin(
      schema.professionals,
      eq(schema.professionals.id, schema.careEncounters.professionalId),
    )
    .leftJoin(voider, eq(voider.id, schema.careEncounters.voidedBy))
    .leftJoin(
      authorMembership,
      and(
        eq(authorMembership.userId, schema.careEncounters.createdBy),
        eq(authorMembership.organizationId, schema.careEncounters.organizationId),
      ),
    );
}

/** Atenciones de la sede, de la más nueva a la más vieja (incluye las anuladas, marcadas). */
export async function listEncounters(
  tx: Transaction,
  options: { siteId: string; specialtyId?: string; residentId?: string; limit?: number },
): Promise<EncounterRow[]> {
  return selectEncounters(tx)
    .where(
      and(
        eq(schema.careEncounters.siteId, options.siteId),
        options.specialtyId
          ? eq(schema.careEncounters.specialtyId, options.specialtyId)
          : undefined,
        options.residentId ? eq(schema.careEncounters.residentId, options.residentId) : undefined,
      ),
    )
    .orderBy(desc(schema.careEncounters.occurredAt), desc(schema.careEncounters.id))
    .limit(options.limit ?? 30);
}

export async function getEncounter(
  tx: Transaction,
  encounterId: string,
): Promise<EncounterRow | null> {
  const [row] = await selectEncounters(tx).where(eq(schema.careEncounters.id, encounterId));
  return row ?? null;
}

/**
 * Las atenciones y evoluciones vigentes (sin anular) de un paciente entre dos
 * instantes, de la más vieja a la más nueva: el PDF del mes (D12).
 */
export async function listResidentEncountersBetween(
  tx: Transaction,
  options: { residentId: string; from: Date; to: Date },
): Promise<EncounterRow[]> {
  return selectEncounters(tx)
    .where(
      and(
        eq(schema.careEncounters.residentId, options.residentId),
        isNull(schema.careEncounters.voidedAt),
        gte(schema.careEncounters.occurredAt, options.from),
        lt(schema.careEncounters.occurredAt, options.to),
      ),
    )
    .orderBy(asc(schema.careEncounters.occurredAt), asc(schema.careEncounters.id));
}

/** La última atención vigente (sin anular) de una especialidad para un paciente. */
export async function lastEncounterOf(
  tx: Transaction,
  options: { residentId: string; specialtyId: string },
): Promise<EncounterRow | null> {
  const [row] = await selectEncounters(tx)
    .where(
      and(
        eq(schema.careEncounters.residentId, options.residentId),
        eq(schema.careEncounters.specialtyId, options.specialtyId),
        isNull(schema.careEncounters.voidedAt),
      ),
    )
    .orderBy(desc(schema.careEncounters.occurredAt), desc(schema.careEncounters.id))
    .limit(1);
  return row ?? null;
}

// Evoluciones de los profesionales (docs/decisions/0026) -------------------

/** Las especialidades con alguna atención del paciente (para filtrar su línea de tiempo). */
export async function residentEncounterSpecialties(
  tx: Transaction,
  residentId: string,
): Promise<{ id: string; name: string }[]> {
  return tx
    .selectDistinct({
      id: schema.specialties.id,
      name: schema.specialties.name,
      position: schema.specialties.position,
    })
    .from(schema.careEncounters)
    .innerJoin(schema.specialties, eq(schema.specialties.id, schema.careEncounters.specialtyId))
    .where(eq(schema.careEncounters.residentId, residentId))
    .orderBy(asc(schema.specialties.position), asc(schema.specialties.name))
    .then((rows) => rows.map(({ id, name }) => ({ id, name })));
}

export interface MySpecialty {
  id: string;
  name: string;
  active: boolean;
}

/** La especialidad de la cuenta en la residencia activa (solo Profesional la tiene). */
export async function mySpecialty(tx: Transaction, userId: string): Promise<MySpecialty | null> {
  const [row] = await tx
    .select({
      id: schema.specialties.id,
      name: schema.specialties.name,
      active: schema.specialties.active,
    })
    .from(schema.organizationMemberships)
    .innerJoin(
      schema.specialties,
      eq(schema.specialties.id, schema.organizationMemberships.specialtyId),
    )
    .where(
      and(
        eq(schema.organizationMemberships.userId, userId),
        eq(schema.organizationMemberships.organizationId, sql`(select app.current_org_id())`),
        eq(schema.organizationMemberships.status, "active"),
      ),
    );
  return row ?? null;
}

export interface RoundOptions {
  siteId: string;
  specialtyId: string;
  weekStart: Date;
  /**
   * La ronda de una persona (docs/decisions/0039): todos los pacientes, y
   * cuentan como hechos solo los que evolucionó ella. Sin esto, cuenta lo que
   * haya registrado cualquiera en la especialidad.
   */
  authorId?: string;
}

export interface RoundRow {
  residentId: string;
  firstName: string;
  lastName: string;
  roomLabel: string | null;
  status: string;
  /** La última evolución (o atención) vigente de la especialidad. */
  lastAt: Date | null;
  lastAuthorId: string | null;
  lastAuthorName: string | null;
  /** Ya tiene una desde el lunes de esta semana (de `authorId`, si se pidió). */
  doneThisWeek: boolean;
}

/** Escritas por esta persona; una atención cargada a nombre de un externo no es suya. */
const writtenBy = (userId: string | undefined) =>
  userId ? sql`and e.created_by = ${userId} and e.professional_id is null` : sql``;

/** Condición sobre `residents`: tiene una atención vigente de la ronda desde el lunes. */
const doneInRound = (options: RoundOptions) => sql<boolean>`exists (
  select 1 from care_encounters e
  where e.resident_id = residents.id
    and e.site_id = ${options.siteId}
    and e.specialty_id = ${options.specialtyId}
    and e.voided_at is null
    and e.occurred_at >= ${options.weekStart.toISOString()}::timestamptz
    ${writtenBy(options.authorId)}
)`;

/**
 * La ronda de la semana de una especialidad: cada paciente activo o
 * internado fuera, con su última atención vigente de la especialidad y
 * quién la registró. Por número de habitación y apellido, como se recorre
 * la casa.
 */
export async function weeklyRound(tx: Transaction, options: RoundOptions): Promise<RoundRow[]> {
  const latest = tx
    .selectDistinctOn([schema.careEncounters.residentId], {
      residentId: schema.careEncounters.residentId,
      lastAt: sql<string>`${schema.careEncounters.occurredAt}`.as("last_at"),
      authorId: sql<string>`${schema.careEncounters.createdBy}`.as("author_id"),
    })
    .from(schema.careEncounters)
    .where(
      and(
        eq(schema.careEncounters.siteId, options.siteId),
        eq(schema.careEncounters.specialtyId, options.specialtyId),
        isNull(schema.careEncounters.voidedAt),
      ),
    )
    .orderBy(
      schema.careEncounters.residentId,
      desc(schema.careEncounters.occurredAt),
      desc(schema.careEncounters.id),
    )
    .as("latest");
  const rows = await tx
    .select({
      residentId: schema.residents.id,
      firstName: schema.residents.firstName,
      lastName: schema.residents.lastName,
      roomLabel: schema.residents.roomLabel,
      status: schema.residents.status,
      lastAt: latest.lastAt,
      lastAuthorId: latest.authorId,
      lastAuthorName: schema.users.name,
      doneThisWeek: doneInRound(options),
    })
    .from(schema.residents)
    .leftJoin(latest, eq(latest.residentId, schema.residents.id))
    .leftJoin(schema.users, eq(schema.users.id, latest.authorId))
    .where(
      and(
        eq(schema.residents.siteId, options.siteId),
        inArray(schema.residents.status, ["active", "hospitalized"]),
      ),
    )
    .orderBy(
      // Habitaciones como números: la 7 antes que la 12 ("12B" va con la 12).
      sql`nullif(substring(${schema.residents.roomLabel} from '^[0-9]+'), '')::int asc nulls last`,
      sql`${schema.residents.roomLabel} asc nulls last`,
      asc(schema.residents.lastName),
      asc(schema.residents.firstName),
    );
  return rows.map((row) => ({ ...row, lastAt: row.lastAt ? new Date(row.lastAt) : null }));
}

/** Cuántos de la ronda faltan: solo cuentan los pacientes que están en la residencia. */
export function roundProgress(rows: readonly RoundRow[]): { done: number; total: number } {
  const inHouse = rows.filter((row) => row.status === "active");
  return { done: inHouse.filter((row) => row.doneThisWeek).length, total: inHouse.length };
}

/**
 * Lo mismo que roundProgress(weeklyRound(…)) contado en la base, sin traer
 * la lista (Inicio): los pacientes en la residencia y cuántos tienen una
 * atención vigente de la especialidad desde el lunes.
 */
export async function countRoundProgress(
  tx: Transaction,
  options: RoundOptions,
): Promise<{ done: number; total: number }> {
  const [row] = await tx
    .select({
      total: count(),
      done: sql<number>`count(*) filter (where ${doneInRound(options)})::int`,
    })
    .from(schema.residents)
    .where(and(eq(schema.residents.siteId, options.siteId), eq(schema.residents.status, "active")));
  return { done: row?.done ?? 0, total: row?.total ?? 0 };
}

export interface WeekRow {
  specialtyId: string;
  name: string;
  /** El Profesional de la fila; null si la especialidad no tiene ninguno con cuenta. */
  professionalId: string | null;
  professionalName: string | null;
  /** Pacientes en la residencia con una atención vigente suya desde el lunes. */
  done: number;
  lastAt: Date | null;
}

/**
 * Evoluciones de la semana, para Administración: una fila por Profesional con
 * cuenta activa (docs/decisions/0039), porque cada uno evoluciona a todos los
 * pacientes. Una especialidad sin profesionales con cuenta aparece solo si
 * tuvo atenciones esta semana, con lo que haya registrado cualquiera.
 * Con `weekEnd`, una semana cerrada (el resumen del lunes, D13): cuenta solo
 * las atenciones de antes de ese instante.
 */
export async function weekSummaryByProfessional(
  tx: Transaction,
  options: { siteId: string; weekStart: Date; weekEnd?: Date },
): Promise<{ residents: number; rows: WeekRow[] }> {
  const weekStart = options.weekStart.toISOString();
  const beforeEnd = options.weekEnd
    ? sql`and e.occurred_at < ${options.weekEnd.toISOString()}::timestamptz`
    : sql``;
  const [inHouse] = await tx
    .select({ total: count() })
    .from(schema.residents)
    .where(and(eq(schema.residents.siteId, options.siteId), eq(schema.residents.status, "active")));
  // Las subconsultas nombran las tablas a mano: drizzle escribe las columnas sin tabla.
  const ofRow = sql`e.specialty_id = specialties.id
          and e.site_id = ${options.siteId}
          and e.voided_at is null
          and (organization_memberships.user_id is null
            or (e.created_by = organization_memberships.user_id and e.professional_id is null))`;
  const rows = await tx
    .select({
      specialtyId: schema.specialties.id,
      name: schema.specialties.name,
      professionalId: schema.users.id,
      professionalName: schema.users.name,
      done: sql<number>`(
        select count(distinct e.resident_id)::int
        from care_encounters e
        join residents r on r.id = e.resident_id
        where ${ofRow}
          and e.occurred_at >= ${weekStart}::timestamptz
          ${beforeEnd}
          and r.status = 'active'
      )`,
      lastAt: sql<string | null>`(
        select max(e.occurred_at) from care_encounters e
        where ${ofRow}
      )`,
    })
    .from(schema.specialties)
    .leftJoin(
      schema.organizationMemberships,
      and(
        eq(schema.organizationMemberships.specialtyId, schema.specialties.id),
        eq(schema.organizationMemberships.status, "active"),
        // Con varias sedes, solo quienes trabajan en esta (sin sede: en todas).
        or(
          isNull(schema.organizationMemberships.siteId),
          eq(schema.organizationMemberships.siteId, options.siteId),
        ),
      ),
    )
    .leftJoin(schema.users, eq(schema.users.id, schema.organizationMemberships.userId))
    .where(eq(schema.specialties.active, true))
    .orderBy(
      asc(schema.specialties.position),
      asc(schema.specialties.name),
      asc(schema.users.name),
      asc(schema.users.id),
    );
  return {
    residents: inHouse?.total ?? 0,
    rows: rows
      .filter((row) => row.professionalId !== null || row.done > 0)
      .map((row) => ({ ...row, lastAt: row.lastAt ? new Date(row.lastAt) : null })),
  };
}

/** El Profesional activo de una especialidad (para mirar su ronda), o null. */
export async function getSpecialtyProfessional(
  tx: Transaction,
  options: { userId: string; specialtyId: string },
): Promise<{ id: string; name: string } | null> {
  const [row] = await tx
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.organizationMemberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.organizationMemberships.userId))
    .where(
      and(
        eq(schema.organizationMemberships.userId, options.userId),
        eq(schema.organizationMemberships.organizationId, sql`(select app.current_org_id())`),
        eq(schema.organizationMemberships.specialtyId, options.specialtyId),
        eq(schema.organizationMemberships.status, "active"),
      ),
    );
  return row ?? null;
}

/** ¿Esta persona ya evolucionó al paciente desde el lunes? (docs/decisions/0039). */
export async function evolvedThisWeek(
  tx: Transaction,
  options: { residentId: string; specialtyId: string; authorId: string; weekStart: Date },
): Promise<boolean> {
  const [row] = await tx
    .select({ id: schema.careEncounters.id })
    .from(schema.careEncounters)
    .where(
      and(
        eq(schema.careEncounters.residentId, options.residentId),
        eq(schema.careEncounters.specialtyId, options.specialtyId),
        eq(schema.careEncounters.createdBy, options.authorId),
        isNull(schema.careEncounters.professionalId),
        isNull(schema.careEncounters.voidedAt),
        gte(schema.careEncounters.occurredAt, options.weekStart),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export interface LastVisitRow {
  residentId: string;
  firstName: string;
  lastName: string;
  roomLabel: string | null;
  lastAt: Date | null;
}

/**
 * "¿Cuándo lo vio el kinesiólogo por última vez?" (3.9): cada paciente activo
 * o internado fuera, con la fecha de su última atención de la especialidad.
 * Primero los que nunca tuvieron una; después, de la más vieja a la más nueva.
 */
export async function lastVisitsBySpecialty(
  tx: Transaction,
  options: { siteId: string; specialtyId: string },
): Promise<LastVisitRow[]> {
  const last = tx
    .select({
      residentId: schema.careEncounters.residentId,
      lastAt: max(schema.careEncounters.occurredAt).as("last_at"),
    })
    .from(schema.careEncounters)
    .where(
      and(
        eq(schema.careEncounters.specialtyId, options.specialtyId),
        isNull(schema.careEncounters.voidedAt),
      ),
    )
    .groupBy(schema.careEncounters.residentId)
    .as("last_visit");
  const rows = await tx
    .select({
      residentId: schema.residents.id,
      firstName: schema.residents.firstName,
      lastName: schema.residents.lastName,
      roomLabel: schema.residents.roomLabel,
      lastAt: last.lastAt,
    })
    .from(schema.residents)
    .leftJoin(last, eq(last.residentId, schema.residents.id))
    .where(
      and(
        eq(schema.residents.siteId, options.siteId),
        inArray(schema.residents.status, ["active", "hospitalized"]),
      ),
    )
    .orderBy(
      sql`${last.lastAt} asc nulls first`,
      asc(schema.residents.lastName),
      asc(schema.residents.firstName),
    );
  return rows.map((row) => ({ ...row, lastAt: row.lastAt ? new Date(row.lastAt) : null }));
}

export interface ControlRow {
  encounterId: string;
  residentId: string;
  residentFirstName: string;
  residentLastName: string;
  specialtyName: string;
  nextControlOn: string;
  reason: string;
}

/**
 * Próximos controles pedidos en una atención (6.11, paso 7), desde dos
 * semanas atrás hasta un mes adelante. Se descartan los que ya tuvieron una
 * atención posterior de la misma especialidad.
 */
export async function upcomingControls(
  tx: Transaction,
  options: { siteId: string; today: string; specialtyId?: string },
): Promise<ControlRow[]> {
  const from = shiftDate(options.today, -14);
  const to = shiftDate(options.today, 30);
  return tx
    .select({
      encounterId: schema.careEncounters.id,
      residentId: schema.careEncounters.residentId,
      residentFirstName: schema.residents.firstName,
      residentLastName: schema.residents.lastName,
      specialtyName: schema.specialties.name,
      nextControlOn: sql<string>`${schema.careEncounters.nextControlOn}::text`,
      reason: schema.careEncounters.reason,
    })
    .from(schema.careEncounters)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.careEncounters.residentId))
    .innerJoin(schema.specialties, eq(schema.specialties.id, schema.careEncounters.specialtyId))
    .where(
      and(
        eq(schema.careEncounters.siteId, options.siteId),
        isNull(schema.careEncounters.voidedAt),
        inArray(schema.residents.status, ["active", "hospitalized"]),
        gte(schema.careEncounters.nextControlOn, from),
        lte(schema.careEncounters.nextControlOn, to),
        options.specialtyId
          ? eq(schema.careEncounters.specialtyId, options.specialtyId)
          : undefined,
        sql`not exists (
          select 1 from care_encounters later
          where later.resident_id = ${schema.careEncounters.residentId}
            and later.specialty_id = ${schema.careEncounters.specialtyId}
            and later.voided_at is null
            and later.occurred_at > ${schema.careEncounters.occurredAt}
        )`,
      ),
    )
    .orderBy(asc(schema.careEncounters.nextControlOn), asc(schema.residents.lastName))
    .limit(50);
}

function shiftDate(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}

export interface EmergencyRow {
  id: string;
  residentId: string;
  residentFirstName: string;
  residentLastName: string;
  residentRoom: string | null;
  startedAt: Date;
  description: string;
  calls: string | null;
  transferred: boolean;
  transferDestination: string | null;
  status: string;
  outcome: string | null;
  closedAt: Date | null;
  closedByName: string | null;
  createdBy: string;
  authorName: string;
  createdAt: Date;
}

const closer = aliasedTable(schema.users, "closer");

function selectEmergencies(tx: Transaction) {
  return tx
    .select({
      id: schema.emergencies.id,
      residentId: schema.emergencies.residentId,
      residentFirstName: schema.residents.firstName,
      residentLastName: schema.residents.lastName,
      residentRoom: schema.residents.roomLabel,
      startedAt: schema.emergencies.startedAt,
      description: schema.emergencies.description,
      calls: schema.emergencies.calls,
      transferred: schema.emergencies.transferred,
      transferDestination: schema.emergencies.transferDestination,
      status: schema.emergencies.status,
      outcome: schema.emergencies.outcome,
      closedAt: schema.emergencies.closedAt,
      closedByName: closer.name,
      createdBy: schema.emergencies.createdBy,
      authorName: schema.users.name,
      createdAt: schema.emergencies.createdAt,
    })
    .from(schema.emergencies)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.emergencies.residentId))
    .innerJoin(schema.users, eq(schema.users.id, schema.emergencies.createdBy))
    .leftJoin(closer, eq(closer.id, schema.emergencies.closedBy));
}

/** Emergencias de la sede: primero las abiertas, después de la más nueva a la más vieja. */
export async function listEmergencies(
  tx: Transaction,
  options: { siteId: string; residentId?: string; limit?: number },
): Promise<EmergencyRow[]> {
  return selectEmergencies(tx)
    .where(
      and(
        eq(schema.emergencies.siteId, options.siteId),
        options.residentId ? eq(schema.emergencies.residentId, options.residentId) : undefined,
      ),
    )
    .orderBy(
      sql`${schema.emergencies.status} = 'open' desc`,
      desc(schema.emergencies.startedAt),
      desc(schema.emergencies.id),
    )
    .limit(options.limit ?? 50);
}

export async function getEmergency(
  tx: Transaction,
  emergencyId: string,
): Promise<EmergencyRow | null> {
  const [row] = await selectEmergencies(tx).where(eq(schema.emergencies.id, emergencyId));
  return row ?? null;
}

export async function countOpenEmergencies(tx: Transaction, siteId: string): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(schema.emergencies)
    .where(and(eq(schema.emergencies.siteId, siteId), eq(schema.emergencies.status, "open")));
  return row?.total ?? 0;
}
