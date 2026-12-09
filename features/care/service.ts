import { and, asc, eq, isNull, max, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { diffChanges, recordAudit } from "@/lib/audit";
import type { Transaction } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { CONCURRENT_CHANGE_MESSAGE, DomainError } from "@/lib/errors";
import { emitDomainEvent } from "@/lib/events";
import { fromLocal } from "@/lib/time/zoned";

import {
  EVOLUTION_REASON,
  type CloseEmergencyInput,
  type EmergencyInput,
  type EncounterInput,
  type EvolutionInput,
  type ProfessionalInput,
  type SnippetInput,
  type SpecialtyInput,
  type VoidEncounterInput,
} from "./schemas";

/*
 * Reglas del seguimiento del cuidado (docs/decisions/0017):
 * - especialidades y profesionales no se borran: se desactivan;
 * - una atención o una emergencia se registra sobre un paciente activo o
 *   internado fuera, y no puede ser futura;
 * - una atención no se corrige: se anula con motivo y se registra de nuevo;
 *   la anula quien la registró o quien gestiona el cuidado (0026);
 * - una evolución es una atención en la residencia con la especialidad de la
 *   cuenta del Profesional que la escribe (0026);
 * - una emergencia se cierra con el resultado.
 * Los permisos los verifica la Server Action (y la base, en sus políticas).
 * La auditoría no copia textos clínicos (quedan en su tabla): registra qué
 * se hizo, quién y sobre qué paciente.
 */

/** Margen para el reloj del teléfono: hasta 5 minutos "en el futuro". */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

async function siteTimezone(tx: Transaction, siteId: string): Promise<string> {
  const [site] = await tx
    .select({ timezone: schema.sites.timezone })
    .from(schema.sites)
    .where(eq(schema.sites.id, siteId));
  if (!site) throw new DomainError("La sede no existe.");
  return site.timezone;
}

async function activeResident(tx: Transaction, residentId: string) {
  const [resident] = await tx
    .select({ status: schema.residents.status, siteId: schema.residents.siteId })
    .from(schema.residents)
    .where(eq(schema.residents.id, residentId));
  if (!resident || !["active", "hospitalized"].includes(resident.status)) {
    throw new DomainError("Ese paciente no está activo: no se le pueden registrar atenciones.");
  }
  return resident;
}

/** Fecha y hora locales de la sede ("2026-11-03", "14:30") a un instante. */
export function localInstant(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return fromLocal(
    { year: year!, month: month!, day: day!, hour: hour!, minute: minute! },
    timeZone,
  );
}

function assertNotFuture(instant: Date, now: Date, field: string) {
  if (instant.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new DomainError("La fecha y hora no pueden ser futuras.", field);
  }
}

// Especialidades ------------------------------------------------------------

async function assertUniqueSpecialty(tx: Transaction, name: string, exceptId: string | null) {
  const [duplicate] = await tx
    .select({ id: schema.specialties.id })
    .from(schema.specialties)
    .where(eq(schema.specialties.name, name));
  if (duplicate && duplicate.id !== exceptId) {
    throw new DomainError("Ya hay una especialidad con ese nombre.", "name");
  }
}

export async function createSpecialty(
  tx: Transaction,
  actor: TenantContext,
  input: Pick<SpecialtyInput, "name">,
): Promise<string> {
  await assertUniqueSpecialty(tx, input.name, null);
  const [last] = await tx
    .select({ position: max(schema.specialties.position) })
    .from(schema.specialties);
  const [row] = await tx
    .insert(schema.specialties)
    .values({
      organizationId: actor.organizationId,
      name: input.name,
      position: (last?.position ?? 0) + 1,
    })
    .returning({ id: schema.specialties.id });
  await recordAudit(tx, actor, {
    action: "care.specialty_created",
    entityType: "specialty",
    entityId: row!.id,
    changes: diffChanges(null, { name: input.name }),
  });
  return row!.id;
}

export async function updateSpecialty(
  tx: Transaction,
  actor: TenantContext,
  specialtyId: string,
  input: SpecialtyInput,
): Promise<void> {
  const [current] = await tx
    .select()
    .from(schema.specialties)
    .where(eq(schema.specialties.id, specialtyId));
  if (!current) throw new DomainError("Esa especialidad no existe.");
  await assertUniqueSpecialty(tx, input.name, specialtyId);
  const changes = diffChanges(
    { name: current.name, active: current.active },
    { name: input.name, active: input.active },
  );
  if (!changes) throw new DomainError("No hay cambios para guardar.");
  await tx
    .update(schema.specialties)
    .set({ name: input.name, active: input.active })
    .where(eq(schema.specialties.id, specialtyId));
  await recordAudit(tx, actor, {
    action: "care.specialty_updated",
    entityType: "specialty",
    entityId: specialtyId,
    changes,
  });
}

// Profesionales -------------------------------------------------------------

async function assertActiveSpecialty(tx: Transaction, specialtyId: string, allowInactive?: string) {
  const [specialty] = await tx
    .select({ id: schema.specialties.id, active: schema.specialties.active })
    .from(schema.specialties)
    .where(eq(schema.specialties.id, specialtyId));
  if (!specialty || (!specialty.active && specialty.id !== allowInactive)) {
    throw new DomainError("Elegí la especialidad.", "specialtyId");
  }
}

const professionalFields = (input: ProfessionalInput) => ({
  name: input.name,
  specialtyId: input.specialtyId,
  kind: input.kind,
  licenseNumber: input.licenseNumber,
  phone: input.phone,
  institution: input.institution,
  notes: input.notes,
});

export async function createProfessional(
  tx: Transaction,
  actor: TenantContext,
  input: ProfessionalInput,
): Promise<string> {
  await assertActiveSpecialty(tx, input.specialtyId);
  const [row] = await tx
    .insert(schema.professionals)
    .values({
      organizationId: actor.organizationId,
      ...professionalFields(input),
      createdBy: actor.userId,
    })
    .returning({ id: schema.professionals.id });
  await recordAudit(tx, actor, {
    action: "care.professional_created",
    entityType: "professional",
    entityId: row!.id,
    changes: diffChanges(null, { name: input.name, kind: input.kind }),
  });
  return row!.id;
}

export async function updateProfessional(
  tx: Transaction,
  actor: TenantContext,
  professionalId: string,
  input: ProfessionalInput,
): Promise<void> {
  const [current] = await tx
    .select()
    .from(schema.professionals)
    .where(eq(schema.professionals.id, professionalId));
  if (!current) throw new DomainError("Ese profesional no existe.");
  // Puede seguir en una especialidad que se desactivó, pero no pasar a una.
  await assertActiveSpecialty(tx, input.specialtyId, current.specialtyId);
  const next = { ...professionalFields(input), active: input.active };
  const changes = diffChanges(
    {
      name: current.name,
      specialtyId: current.specialtyId,
      kind: current.kind,
      licenseNumber: current.licenseNumber,
      phone: current.phone,
      institution: current.institution,
      notes: current.notes,
      active: current.active,
    },
    next,
  );
  if (!changes) throw new DomainError("No hay cambios para guardar.");
  await tx
    .update(schema.professionals)
    .set(next)
    .where(eq(schema.professionals.id, professionalId));
  await recordAudit(tx, actor, {
    action: "care.professional_updated",
    entityType: "professional",
    entityId: professionalId,
    changes,
  });
}

// Frases frecuentes (D14 del roadmap) ---------------------------------------

async function assertUniqueSnippet(
  tx: Transaction,
  specialtyId: string,
  text: string,
  exceptId: string | null,
) {
  const [duplicate] = await tx
    .select({ id: schema.evolutionSnippets.id })
    .from(schema.evolutionSnippets)
    .where(
      and(
        eq(schema.evolutionSnippets.specialtyId, specialtyId),
        eq(schema.evolutionSnippets.text, text),
      ),
    );
  if (duplicate && duplicate.id !== exceptId) {
    throw new DomainError("Esa frase ya está en la especialidad.", "text");
  }
}

/** Agrega una frase al final de la lista de la especialidad (activa). */
export async function createSnippet(
  tx: Transaction,
  actor: TenantContext,
  specialtyId: string,
  input: Pick<SnippetInput, "text">,
): Promise<string> {
  await assertActiveSpecialty(tx, specialtyId);
  await assertUniqueSnippet(tx, specialtyId, input.text, null);
  const [last] = await tx
    .select({ position: max(schema.evolutionSnippets.position) })
    .from(schema.evolutionSnippets)
    .where(eq(schema.evolutionSnippets.specialtyId, specialtyId));
  const [row] = await tx
    .insert(schema.evolutionSnippets)
    .values({
      organizationId: actor.organizationId,
      specialtyId,
      text: input.text,
      position: (last?.position ?? 0) + 1,
      createdBy: actor.userId,
    })
    .returning({ id: schema.evolutionSnippets.id });
  // Una frase es un modelo de texto, no un dato de un paciente: va en el registro.
  await recordAudit(tx, actor, {
    action: "care.snippet_created",
    entityType: "evolution_snippet",
    entityId: row!.id,
    changes: diffChanges(null, { text: input.text }),
    metadata: { specialtyId },
  });
  return row!.id;
}

/** Cambia el texto o la desactiva (o la vuelve a activar). */
export async function updateSnippet(
  tx: Transaction,
  actor: TenantContext,
  snippetId: string,
  input: SnippetInput,
): Promise<void> {
  const [current] = await tx
    .select()
    .from(schema.evolutionSnippets)
    .where(eq(schema.evolutionSnippets.id, snippetId));
  if (!current) throw new DomainError("Esa frase no existe.");
  await assertUniqueSnippet(tx, current.specialtyId, input.text, snippetId);
  const changes = diffChanges(
    { text: current.text, active: current.active },
    { text: input.text, active: input.active },
  );
  if (!changes) throw new DomainError("No hay cambios para guardar.");
  // Sin care.manage, la política de la base no deja tocar la fila.
  const updated = await tx
    .update(schema.evolutionSnippets)
    .set({ text: input.text, active: input.active })
    .where(eq(schema.evolutionSnippets.id, snippetId))
    .returning({ id: schema.evolutionSnippets.id });
  if (updated.length === 0) throw new DomainError("Esa frase no existe.");
  await recordAudit(tx, actor, {
    action: "care.snippet_updated",
    entityType: "evolution_snippet",
    entityId: snippetId,
    changes,
    metadata: { specialtyId: current.specialtyId },
  });
}

/** Sube o baja una frase dentro de su especialidad. */
export async function moveSnippet(
  tx: Transaction,
  actor: TenantContext,
  snippetId: string,
  direction: "up" | "down",
): Promise<void> {
  const table = schema.evolutionSnippets;
  const [current] = await tx
    .select({ specialtyId: table.specialtyId })
    .from(table)
    .where(eq(table.id, snippetId));
  if (!current) throw new DomainError("Esa frase no existe.");
  const items = await tx
    .select({ id: table.id })
    .from(table)
    .where(eq(table.specialtyId, current.specialtyId))
    .orderBy(asc(table.position), asc(table.createdAt));
  const index = items.findIndex((item) => item.id === snippetId);
  const swapWith = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || swapWith < 0 || swapWith >= items.length) return;
  const reordered = items.slice();
  [reordered[index], reordered[swapWith]] = [reordered[swapWith]!, reordered[index]!];
  for (const [position, item] of reordered.entries()) {
    await tx
      .update(table)
      .set({ position: position + 1 })
      .where(eq(table.id, item.id));
  }
  await recordAudit(tx, actor, {
    action: "care.snippet_reordered",
    entityType: "evolution_snippet",
    entityId: snippetId,
    metadata: {
      specialtyId: current.specialtyId,
      direccion: direction === "up" ? "arriba" : "abajo",
    },
  });
}

// Atenciones ----------------------------------------------------------------

/** Id del formulario (B2 de la auditoría): el mismo envío dos veces no duplica. */
type Idempotent = { clientRequestId?: string | null };

export async function recordEncounter(
  tx: Transaction,
  actor: TenantContext,
  input: EncounterInput & { residentId: string } & Idempotent,
  now = new Date(),
): Promise<string> {
  const resident = await activeResident(tx, input.residentId);
  await assertActiveSpecialty(tx, input.specialtyId);
  if (input.professionalId) {
    const [professional] = await tx
      .select({ active: schema.professionals.active })
      .from(schema.professionals)
      .where(eq(schema.professionals.id, input.professionalId));
    if (!professional?.active) throw new DomainError("Elegí el profesional.", "professionalId");
  }
  const timeZone = await siteTimezone(tx, resident.siteId);
  const occurredAt = localInstant(input.occurredDate, input.occurredTime, timeZone);
  assertNotFuture(occurredAt, now, "occurredTime");
  if (input.nextControlOn && input.nextControlOn < input.occurredDate) {
    throw new DomainError(
      "El próximo control tiene que ser después de la atención.",
      "nextControlOn",
    );
  }

  const [row] = await tx
    .insert(schema.careEncounters)
    .values({
      organizationId: actor.organizationId,
      siteId: resident.siteId,
      residentId: input.residentId,
      specialtyId: input.specialtyId,
      professionalId: input.professionalId,
      occurredAt,
      location: input.location,
      reason: input.reason,
      notes: input.notes,
      instructions: input.instructions,
      nextControlOn: input.nextControlOn,
      createdBy: actor.userId,
      clientRequestId: input.clientRequestId ?? null,
    })
    .onConflictDoNothing({
      target: [schema.careEncounters.organizationId, schema.careEncounters.clientRequestId],
      where: sql`${schema.careEncounters.clientRequestId} is not null`,
    })
    .returning({ id: schema.careEncounters.id });
  if (!row) {
    // El mismo formulario ya se guardó (un reintento): no se duplica ni se audita dos veces.
    return existingByRequest(tx, schema.careEncounters, input.clientRequestId);
  }
  await recordAudit(tx, actor, {
    action: "care.encounter_recorded",
    entityType: "care_encounter",
    entityId: row.id,
    siteId: resident.siteId,
    metadata: { residentId: input.residentId, specialtyId: input.specialtyId },
  });
  return row.id;
}

/** La fila que ya guardó ese mismo formulario (RLS: solo de esta residencia). */
async function existingByRequest(
  tx: Transaction,
  table: typeof schema.careEncounters | typeof schema.emergencies,
  clientRequestId: string | null | undefined,
): Promise<string> {
  if (!clientRequestId) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
  const [existing] = await tx
    .select({ id: table.id })
    .from(table)
    .where(eq(table.clientRequestId, clientRequestId));
  if (!existing) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
  return existing.id;
}

/**
 * Evolución de un Profesional (docs/decisions/0026): una atención en la
 * residencia con la especialidad de su cuenta, sin elegir profesional
 * (quien la escribe es quien atendió).
 */
export async function recordEvolution(
  tx: Transaction,
  actor: TenantContext,
  input: EvolutionInput & { residentId: string } & Idempotent,
  now = new Date(),
): Promise<string> {
  const [membership] = await tx
    .select({
      specialtyId: schema.organizationMemberships.specialtyId,
      specialtyActive: schema.specialties.active,
    })
    .from(schema.organizationMemberships)
    .leftJoin(
      schema.specialties,
      eq(schema.specialties.id, schema.organizationMemberships.specialtyId),
    )
    .where(
      and(
        eq(schema.organizationMemberships.userId, actor.userId),
        eq(schema.organizationMemberships.organizationId, actor.organizationId),
      ),
    );
  if (!membership?.specialtyId) {
    throw new DomainError(
      "Tu cuenta no tiene especialidad: pedile a Administración que la cargue en tu ficha de usuario.",
    );
  }
  if (!membership.specialtyActive) {
    throw new DomainError("Tu especialidad está desactivada: avisale a Administración.");
  }
  return recordEncounter(
    tx,
    actor,
    {
      residentId: input.residentId,
      specialtyId: membership.specialtyId,
      professionalId: null,
      occurredDate: input.occurredDate,
      occurredTime: input.occurredTime,
      location: "in_house",
      reason: EVOLUTION_REASON,
      notes: input.notes,
      instructions: input.instructions,
      nextControlOn: input.nextControlOn,
      clientRequestId: input.clientRequestId,
    },
    now,
  );
}

/** ¿Quien actúa gestiona el cuidado? (la misma función que usan las políticas). */
async function canManageCare(tx: Transaction): Promise<boolean> {
  const result = await tx.execute<{ allowed: boolean }>(
    sql`select app.current_user_can('care.manage') as allowed`,
  );
  return result.rows[0]?.allowed === true;
}

export async function voidEncounter(
  tx: Transaction,
  actor: TenantContext,
  encounterId: string,
  input: VoidEncounterInput,
): Promise<void> {
  const [current] = await tx
    .select({
      createdBy: schema.careEncounters.createdBy,
      voidedAt: schema.careEncounters.voidedAt,
    })
    .from(schema.careEncounters)
    .where(eq(schema.careEncounters.id, encounterId));
  if (!current || current.voidedAt) {
    throw new DomainError("Esa atención no existe o ya está anulada.");
  }
  if (current.createdBy !== actor.userId && !(await canManageCare(tx))) {
    throw new DomainError("Solo la puede anular quien la registró o Administración.");
  }
  const updated = await tx
    .update(schema.careEncounters)
    .set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: input.voidReason })
    .where(and(eq(schema.careEncounters.id, encounterId), isNull(schema.careEncounters.voidedAt)))
    .returning({
      siteId: schema.careEncounters.siteId,
      residentId: schema.careEncounters.residentId,
    });
  const row = updated[0];
  if (!row) throw new DomainError("Esa atención no existe o ya está anulada.");
  await recordAudit(tx, actor, {
    action: "care.encounter_voided",
    entityType: "care_encounter",
    entityId: encounterId,
    siteId: row.siteId,
    metadata: { residentId: row.residentId },
  });
}

// Emergencias ---------------------------------------------------------------

function transferFields(input: { transferred: boolean; transferDestination: string | null }) {
  return {
    transferred: input.transferred,
    transferDestination: input.transferred ? input.transferDestination : null,
  };
}

export async function recordEmergency(
  tx: Transaction,
  actor: TenantContext,
  input: EmergencyInput & { residentId: string } & Idempotent,
  now = new Date(),
): Promise<string> {
  const [resident] = await tx
    .select({ status: schema.residents.status, siteId: schema.residents.siteId })
    .from(schema.residents)
    .where(eq(schema.residents.id, input.residentId));
  if (!resident || !["active", "hospitalized"].includes(resident.status)) {
    throw new DomainError("Ese paciente no está activo: no se le puede registrar una emergencia.");
  }
  const timeZone = await siteTimezone(tx, resident.siteId);
  const startedAt = localInstant(input.startedDate, input.startedTime, timeZone);
  assertNotFuture(startedAt, now, "startedTime");

  const [row] = await tx
    .insert(schema.emergencies)
    .values({
      organizationId: actor.organizationId,
      siteId: resident.siteId,
      residentId: input.residentId,
      startedAt,
      description: input.description,
      calls: input.calls,
      ...transferFields(input),
      createdBy: actor.userId,
      clientRequestId: input.clientRequestId ?? null,
    })
    .onConflictDoNothing({
      target: [schema.emergencies.organizationId, schema.emergencies.clientRequestId],
      where: sql`${schema.emergencies.clientRequestId} is not null`,
    })
    .returning({ id: schema.emergencies.id });
  if (!row) return existingByRequest(tx, schema.emergencies, input.clientRequestId);
  await recordAudit(tx, actor, {
    action: "emergency.recorded",
    entityType: "emergency",
    entityId: row.id,
    siteId: resident.siteId,
    changes: diffChanges(null, { transferred: input.transferred }),
    metadata: { residentId: input.residentId },
  });
  // Lo mira el worker para las alertas por reglas (A4, docs/decisions/0034).
  await emitDomainEvent(tx, actor, {
    type: "emergency.recorded",
    entityType: "emergency",
    entityId: row.id,
    siteId: resident.siteId,
    payload: { residentId: input.residentId },
  });
  return row.id;
}

export async function closeEmergency(
  tx: Transaction,
  actor: TenantContext,
  emergencyId: string,
  input: CloseEmergencyInput,
): Promise<void> {
  const updated = await tx
    .update(schema.emergencies)
    .set({
      calls: input.calls,
      ...transferFields(input),
      outcome: input.outcome,
      status: "closed",
      closedAt: new Date(),
      closedBy: actor.userId,
    })
    .where(and(eq(schema.emergencies.id, emergencyId), eq(schema.emergencies.status, "open")))
    .returning({ siteId: schema.emergencies.siteId, residentId: schema.emergencies.residentId });
  const row = updated[0];
  if (!row) throw new DomainError("Esa emergencia no existe o ya está cerrada.");
  await recordAudit(tx, actor, {
    action: "emergency.closed",
    entityType: "emergency",
    entityId: emergencyId,
    siteId: row.siteId,
    changes: diffChanges(null, { transferred: input.transferred }),
    metadata: { residentId: row.residentId },
  });
}
