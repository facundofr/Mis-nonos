import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { Transaction } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { CONCURRENT_CHANGE_MESSAGE, DomainError } from "@/lib/errors";
import { currentShift } from "@/lib/time/shifts";
import { localDateKey, toLocal } from "@/lib/time/zoned";

import { listShifts } from "../organizations/queries";
import { isDueOn, occurrenceFor } from "./recurrence";
import type { CancelTaskInput, TaskInput } from "./schemas";

/*
 * Tareas con responsable (B4 del roadmap, docs/decisions/0036):
 * - las crean quienes cargan el cuidado (tasks.manage) sobre un paciente
 *   activo o internado fuera;
 * - las marca hechas cualquiera con tasks.complete (también Asistente),
 *   una vez por fecha (la del turno, si tiene);
 * - no se borran: se cancelan con motivo (quien la creó o care.manage);
 * - «hecha» se deshace si fue un error (0038): quien la marcó o care.manage.
 * La auditoría no lleva el texto de la tarea (puede tener datos de salud).
 */

export async function createTask(
  tx: Transaction,
  actor: TenantContext,
  input: TaskInput & { residentId: string; clientRequestId?: string | null },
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
    throw new DomainError("Ese paciente no está activo: no se le pueden crear tareas.");
  }
  const today = localDateKey(toLocal(now, resident.timezone));
  if (input.startsOn < today) {
    throw new DomainError("La fecha no puede ser pasada.", "startsOn");
  }
  if (input.shiftId) {
    const [shift] = await tx
      .select({ id: schema.shifts.id })
      .from(schema.shifts)
      .where(
        and(
          eq(schema.shifts.id, input.shiftId),
          eq(schema.shifts.siteId, resident.siteId),
          eq(schema.shifts.active, true),
        ),
      );
    if (!shift) throw new DomainError("Elegí un turno de la lista.", "shiftId");
  }
  if (input.assigneeUserId) {
    const [member] = await tx
      .select({ id: schema.organizationMemberships.id })
      .from(schema.organizationMemberships)
      .where(
        and(
          eq(schema.organizationMemberships.organizationId, actor.organizationId),
          eq(schema.organizationMemberships.userId, input.assigneeUserId),
          eq(schema.organizationMemberships.status, "active"),
        ),
      );
    if (!member) throw new DomainError("Elegí a alguien del personal.", "assignee");
  } else {
    const [role] = await tx
      .select({ id: schema.roles.id })
      .from(schema.roles)
      .where(and(eq(schema.roles.id, input.assigneeRoleId!), isNull(schema.roles.organizationId)));
    if (!role) throw new DomainError("Elegí un rol de la lista.", "assignee");
  }

  const [row] = await tx
    .insert(schema.tasks)
    .values({
      organizationId: actor.organizationId,
      siteId: resident.siteId,
      residentId: input.residentId,
      title: input.title,
      notes: input.notes,
      recurrence: input.recurrence,
      startsOn: input.startsOn,
      shiftId: input.shiftId,
      assigneeUserId: input.assigneeUserId,
      assigneeRoleId: input.assigneeRoleId,
      createdBy: actor.userId,
      clientRequestId: input.clientRequestId ?? null,
    })
    .onConflictDoNothing({
      target: [schema.tasks.organizationId, schema.tasks.clientRequestId],
      where: sql`${schema.tasks.clientRequestId} is not null`,
    })
    .returning({ id: schema.tasks.id });
  if (!row) {
    if (!input.clientRequestId) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
    const [existing] = await tx
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.clientRequestId, input.clientRequestId));
    if (!existing) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
    return existing.id;
  }
  await recordAudit(tx, actor, {
    action: "task.created",
    entityType: "task",
    entityId: row.id,
    siteId: resident.siteId,
    metadata: {
      residentId: input.residentId,
      recurrence: input.recurrence,
      assignee: input.assigneeUserId ? "user" : "role",
      withShift: input.shiftId !== null,
    },
  });
  return row.id;
}

/** Cancelar una tarea con el motivo: quien la creó o quien gestiona el cuidado. */
export async function cancelTask(
  tx: Transaction,
  actor: TenantContext,
  taskId: string,
  input: CancelTaskInput,
): Promise<{ residentId: string }> {
  const [row] = await tx
    .update(schema.tasks)
    .set({ cancelledAt: new Date(), cancelledBy: actor.userId, cancelReason: input.cancelReason })
    .where(
      and(
        eq(schema.tasks.id, taskId),
        isNull(schema.tasks.cancelledAt),
        sql`(${schema.tasks.createdBy} = ${actor.userId} or (select app.current_user_can('care.manage')))`,
      ),
    )
    .returning({ residentId: schema.tasks.residentId, siteId: schema.tasks.siteId });
  if (!row) {
    const [task] = await tx
      .select({ cancelledAt: schema.tasks.cancelledAt })
      .from(schema.tasks)
      .where(eq(schema.tasks.id, taskId));
    throw new DomainError(
      task && !task.cancelledAt
        ? "Solo la puede cancelar quien la creó o Administración."
        : "Esa tarea no existe o ya está cancelada.",
    );
  }
  await recordAudit(tx, actor, {
    action: "task.cancelled",
    entityType: "task",
    entityId: taskId,
    siteId: row.siteId,
    metadata: { residentId: row.residentId },
  });
  return { residentId: row.residentId };
}

/**
 * La fecha de la tarea que toca ahora: hoy, o la del turno en curso (la del
 * turno noche que empezó ayer es la de ayer). Es la única que se marca y la
 * única que se deshace: las de otros días ya no se ven.
 */
async function dueOccurrence(
  tx: Transaction,
  taskId: string,
  now: Date,
): Promise<{ residentId: string; siteId: string; occurrenceOn: string }> {
  const [task] = await tx
    .select({
      residentId: schema.tasks.residentId,
      siteId: schema.tasks.siteId,
      recurrence: schema.tasks.recurrence,
      startsOn: schema.tasks.startsOn,
      shiftId: schema.tasks.shiftId,
      cancelledAt: schema.tasks.cancelledAt,
      timezone: schema.sites.timezone,
    })
    .from(schema.tasks)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.tasks.siteId))
    .where(eq(schema.tasks.id, taskId));
  if (!task || task.cancelledAt) throw new DomainError("Esa tarea no existe o está cancelada.");
  const today = localDateKey(toLocal(now, task.timezone));
  const current = task.shiftId
    ? currentShift(await listShifts(tx, task.siteId), now, task.timezone)
    : null;
  const occurrenceOn = occurrenceFor(
    task,
    today,
    current ? { shiftId: current.shift.id, shiftDate: current.shiftDate } : null,
  );
  if (!occurrenceOn) throw new DomainError("Esta tarea es de otro turno.");
  if (!isDueOn(task, occurrenceOn)) throw new DomainError("Esta tarea no toca hoy.");
  return { residentId: task.residentId, siteId: task.siteId, occurrenceOn };
}

/**
 * Marcar hecha la tarea de hoy (o del turno en curso). Queda quién y cuándo;
 * dos veces la misma fecha, no. Si se había deshecho (0038), la misma fila
 * se vuelve a marcar a nombre de quien la hizo ahora.
 */
export async function completeTask(
  tx: Transaction,
  actor: TenantContext,
  taskId: string,
  now = new Date(),
): Promise<{ residentId: string; occurrenceOn: string }> {
  const task = await dueOccurrence(tx, taskId, now);
  const { occurrenceOn } = task;
  const [row] = await tx
    .insert(schema.taskCompletions)
    .values({
      organizationId: actor.organizationId,
      taskId,
      occurrenceOn,
      completedBy: actor.userId,
      completedAt: now,
    })
    .onConflictDoUpdate({
      target: [schema.taskCompletions.taskId, schema.taskCompletions.occurrenceOn],
      set: { completedBy: actor.userId, completedAt: now, undoneAt: null, undoneBy: null },
      setWhere: isNotNull(schema.taskCompletions.undoneAt),
    })
    .returning({ id: schema.taskCompletions.id });
  if (!row) throw new DomainError("Esa tarea ya estaba hecha.");
  await recordAudit(tx, actor, {
    action: "task.completed",
    entityType: "task",
    entityId: taskId,
    siteId: task.siteId,
    metadata: { residentId: task.residentId, occurrenceOn },
  });
  return { residentId: task.residentId, occurrenceOn };
}

/**
 * Deshacer «hecha» (0038), si se marcó por error: solo la de ahora (hoy o
 * el turno en curso), y solo quien la marcó o quien gestiona el cuidado.
 * No se borra: queda quién la deshizo y cuándo, y la tarea vuelve a estar
 * para hacer. `shown` es la marca que la persona tenía en pantalla: si ya es
 * otra (cambió el día, o alguien la volvió a marcar), no se toca.
 */
export async function undoTaskCompletion(
  tx: Transaction,
  actor: TenantContext,
  taskId: string,
  shown: { occurrenceOn: string; completedAt: Date },
  now = new Date(),
): Promise<{ residentId: string; occurrenceOn: string }> {
  const task = await dueOccurrence(tx, taskId, now);
  const { occurrenceOn } = task;
  if (shown.occurrenceOn !== occurrenceOn) throw new DomainError(CONCURRENT_CHANGE_MESSAGE);
  const occurrence = and(
    eq(schema.taskCompletions.taskId, taskId),
    eq(schema.taskCompletions.occurrenceOn, occurrenceOn),
    isNull(schema.taskCompletions.undoneAt),
  );
  const [row] = await tx
    .update(schema.taskCompletions)
    .set({ undoneAt: now, undoneBy: actor.userId })
    .where(
      and(
        occurrence,
        // En milisegundos: es lo que llega a la pantalla.
        sql`date_trunc('milliseconds', ${schema.taskCompletions.completedAt}) = ${shown.completedAt.toISOString()}::timestamptz`,
        sql`(${schema.taskCompletions.completedBy} = ${actor.userId} or (select app.current_user_can('care.manage')))`,
      ),
    )
    .returning({ completedBy: schema.taskCompletions.completedBy });
  if (!row) {
    const [done] = await tx
      .select({ completedAt: schema.taskCompletions.completedAt })
      .from(schema.taskCompletions)
      .where(occurrence);
    if (!done) throw new DomainError("Esa tarea no está marcada como hecha.");
    throw new DomainError(
      done.completedAt.getTime() === shown.completedAt.getTime()
        ? "Solo la puede deshacer quien la marcó o Administración."
        : CONCURRENT_CHANGE_MESSAGE,
    );
  }
  await recordAudit(tx, actor, {
    action: "task.completion_undone",
    entityType: "task",
    entityId: taskId,
    siteId: task.siteId,
    metadata: {
      residentId: task.residentId,
      occurrenceOn,
      markedBySamePerson: row.completedBy === actor.userId,
    },
  });
  return { residentId: task.residentId, occurrenceOn };
}
