import { aliasedTable, and, asc, count, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";

import type { TaskRecurrence } from "@/db/schema/tasks";
import * as schema from "@/db/schema";
import type { Transaction } from "@/lib/db/client";

/*
 * Lecturas de las tareas (dentro de withTenant). La base exige
 * tasks.complete para verlas: sin el permiso, listas vacías y cero.
 */

const assigneeUser = aliasedTable(schema.users, "task_assignee");
const completer = aliasedTable(schema.users, "task_completer");

export interface TaskRow {
  id: string;
  residentId: string;
  title: string;
  notes: string | null;
  recurrence: TaskRecurrence;
  startsOn: string;
  shiftId: string | null;
  shiftName: string | null;
  assigneeUserId: string | null;
  assigneeRoleId: string | null;
  /** Nombre de la persona o del rol responsable. */
  assigneeName: string;
  createdBy: string;
  createdAt: Date;
  /** La última vez que se hizo (fecha de la tarea), quién y cuándo. Lo deshecho no cuenta. */
  lastDoneOn: string | null;
  lastDoneById: string | null;
  lastDoneByName: string | null;
  lastDoneAt: Date | null;
}

/**
 * Las tareas vigentes (no canceladas) de un paciente, de la más nueva a la más
 * vieja, sin las de una vez que se hicieron hace más de 7 días.
 */
export async function listResidentTasks(
  tx: Transaction,
  residentId: string,
  now = new Date(),
): Promise<TaskRow[]> {
  const last = tx
    .selectDistinctOn([schema.taskCompletions.taskId], {
      taskId: schema.taskCompletions.taskId,
      occurrenceOn: sql<string>`${schema.taskCompletions.occurrenceOn}`.as("last_done_on"),
      completedAt: sql<Date>`${schema.taskCompletions.completedAt}`.as("last_done_at"),
      completedBy: sql<string>`${schema.taskCompletions.completedBy}`.as("last_done_by"),
    })
    .from(schema.taskCompletions)
    .where(isNull(schema.taskCompletions.undoneAt))
    .orderBy(schema.taskCompletions.taskId, desc(schema.taskCompletions.occurrenceOn))
    .as("last_done");
  const rows = await tx
    .select({
      id: schema.tasks.id,
      residentId: schema.tasks.residentId,
      title: schema.tasks.title,
      notes: schema.tasks.notes,
      recurrence: schema.tasks.recurrence,
      startsOn: schema.tasks.startsOn,
      shiftId: schema.tasks.shiftId,
      shiftName: schema.shifts.name,
      assigneeUserId: schema.tasks.assigneeUserId,
      assigneeRoleId: schema.tasks.assigneeRoleId,
      assigneeUserName: assigneeUser.name,
      assigneeRoleName: schema.roles.name,
      createdBy: schema.tasks.createdBy,
      createdAt: schema.tasks.createdAt,
      lastDoneOn: last.occurrenceOn,
      lastDoneById: last.completedBy,
      lastDoneAt: last.completedAt,
      lastDoneByName: completer.name,
    })
    .from(schema.tasks)
    .leftJoin(schema.shifts, eq(schema.shifts.id, schema.tasks.shiftId))
    .leftJoin(assigneeUser, eq(assigneeUser.id, schema.tasks.assigneeUserId))
    .leftJoin(schema.roles, eq(schema.roles.id, schema.tasks.assigneeRoleId))
    .leftJoin(last, eq(last.taskId, schema.tasks.id))
    .leftJoin(completer, eq(completer.id, last.completedBy))
    .where(
      and(
        eq(schema.tasks.residentId, residentId),
        isNull(schema.tasks.cancelledAt),
        // Las de una vez, hechas hace más de 7 días, ya no ocupan lugar: si
        // no, con el tiempo dejarían afuera de las 100 a las que se repiten.
        sql`(${schema.tasks.recurrence} <> 'once' or not exists (select 1 from task_completions c where c.task_id = ${schema.tasks.id} and c.undone_at is null and c.completed_at < ${now.toISOString()}::timestamptz - interval '7 days'))`,
      ),
    )
    .orderBy(desc(schema.tasks.createdAt), desc(schema.tasks.id))
    .limit(100);
  return rows.map(({ assigneeUserName, assigneeRoleName, lastDoneAt, ...row }) => ({
    ...row,
    assigneeName: assigneeUserName ?? assigneeRoleName ?? "Sin responsable",
    lastDoneAt: lastDoneAt ? new Date(lastDoneAt) : null,
  }));
}

export interface MyTasksOptions {
  siteId: string;
  userId: string;
  roleId: string;
  /** Hoy en la sede (AAAA-MM-DD). */
  today: string;
  /** El turno en curso, si hay: las tareas de ese turno cuentan a su fecha. */
  current: { shiftId: string; shiftDate: string } | null;
}

/**
 * Lo pendiente de la persona ahora (Tareas del turno): sus tareas o las de
 * su rol, de pacientes en la residencia, que tocan hoy (sin turno) o en el
 * turno en curso, y que nadie hizo todavía. La misma regla que
 * features/tasks/recurrence.ts (isDueOn y occurrenceFor), en SQL.
 */
function myPendingTasks(options: MyTasksOptions): SQL {
  const occurrence = options.current
    ? sql`(case when ${schema.tasks.shiftId} is null then ${options.today}::date else ${options.current.shiftDate}::date end)`
    : sql`${options.today}::date`;
  return and(
    eq(schema.tasks.siteId, options.siteId),
    isNull(schema.tasks.cancelledAt),
    eq(schema.residents.status, "active"),
    or(
      eq(schema.tasks.assigneeUserId, options.userId),
      eq(schema.tasks.assigneeRoleId, options.roleId),
    ),
    options.current
      ? or(isNull(schema.tasks.shiftId), eq(schema.tasks.shiftId, options.current.shiftId))
      : isNull(schema.tasks.shiftId),
    sql`${schema.tasks.startsOn} <= ${occurrence}`,
    sql`(${schema.tasks.recurrence} = 'daily'
      or (${schema.tasks.recurrence} = 'once' and ${schema.tasks.startsOn} = ${occurrence})
      or (${schema.tasks.recurrence} = 'weekly' and extract(dow from ${schema.tasks.startsOn}) = extract(dow from ${occurrence})))`,
    sql`not exists (select 1 from task_completions c where c.task_id = ${schema.tasks.id} and c.occurrence_on = ${occurrence} and c.undone_at is null)`,
  )!;
}

export interface MyTaskRow {
  id: string;
  residentId: string;
  title: string;
  shiftName: string | null;
  firstName: string;
  lastName: string;
}

export function listMyTasks(
  tx: Transaction,
  options: MyTasksOptions & { limit?: number },
): Promise<MyTaskRow[]> {
  return tx
    .select({
      id: schema.tasks.id,
      residentId: schema.tasks.residentId,
      title: schema.tasks.title,
      shiftName: schema.shifts.name,
      firstName: schema.residents.firstName,
      lastName: schema.residents.lastName,
    })
    .from(schema.tasks)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.tasks.residentId))
    .leftJoin(schema.shifts, eq(schema.shifts.id, schema.tasks.shiftId))
    .where(myPendingTasks(options))
    .orderBy(asc(schema.residents.lastName), asc(schema.residents.firstName), asc(schema.tasks.id))
    .limit(options.limit ?? 20);
}

/** Cuántas tareas pendientes tiene la persona ahora (con count, sin traer la lista). */
export async function countMyTasks(tx: Transaction, options: MyTasksOptions): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(schema.tasks)
    .innerJoin(schema.residents, eq(schema.residents.id, schema.tasks.residentId))
    .where(myPendingTasks(options));
  return row?.value ?? 0;
}

export interface AssigneeOptions {
  people: { userId: string; name: string; roleName: string }[];
  roles: { roleId: string; name: string }[];
}

/** A quién se le puede dar una tarea: personas activas y los roles del sistema. */
export async function taskAssigneeOptions(tx: Transaction): Promise<AssigneeOptions> {
  const people = await tx
    .select({
      userId: schema.users.id,
      name: schema.users.name,
      roleName: schema.roles.name,
    })
    .from(schema.organizationMemberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.organizationMemberships.userId))
    .innerJoin(schema.roles, eq(schema.roles.id, schema.organizationMemberships.roleId))
    .where(
      and(
        sql`${schema.organizationMemberships.organizationId} = (select app.current_org_id())`,
        eq(schema.organizationMemberships.status, "active"),
      ),
    )
    .orderBy(asc(schema.users.name));
  const roles = await tx
    .select({ roleId: schema.roles.id, name: schema.roles.name })
    .from(schema.roles)
    .where(isNull(schema.roles.organizationId))
    .orderBy(asc(schema.roles.name));
  return { people, roles };
}
