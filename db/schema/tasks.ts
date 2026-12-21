import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { appRole, createdAt, primaryId } from "./_shared";
import { roles } from "./access";
import { users } from "./auth";
import { shifts } from "./catalogs";
import { residents } from "./residents";
import { organizations, sites } from "./tenancy";

/*
 * Tareas con responsable (B4 del roadmap, docs/decisions/0036): «cambiar de
 * posición cada 2 horas», «control de glucemia antes del almuerzo». Una
 * tarea es de un paciente, tiene un responsable (una persona o un rol) y,
 * si hace falta, un turno. Se repite una vez, todos los días o una vez por
 * semana (el día de la semana de `starts_on`). Cada vez que se hace queda en
 * `task_completions`, con quién y cuándo. Nada se borra: las tareas se
 * cancelan con motivo. Módulo "care".
 */

export const TASK_RECURRENCES = ["once", "daily", "weekly"] as const;
export type TaskRecurrence = (typeof TASK_RECURRENCES)[number];
export const TASK_TITLE_MAX_LENGTH = 120;
export const TASK_NOTES_MAX_LENGTH = 500;
export const TASK_REASON_MAX_LENGTH = 200;

const organizationId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "restrict" });

const inOrg = sql`organization_id = (select app.current_org_id())`;
const systemOr = (permission: string) =>
  sql`((select app.current_user_id()) is null or (select app.current_user_can(${sql.raw(`'${permission}'`)})))`;

export const tasks = pgTable(
  "tasks",
  {
    id: primaryId(),
    organizationId: organizationId(),
    siteId: uuid("site_id").notNull(),
    residentId: uuid("resident_id").notNull(),
    title: text("title").notNull(),
    notes: text("notes"),
    recurrence: text("recurrence").$type<TaskRecurrence>().notNull(),
    // La única vez, o desde cuándo se repite (y qué día de la semana, si es semanal).
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    // Turno opcional: sin turno, la tarea es de todo el día.
    shiftId: uuid("shift_id"),
    // Responsable: una persona o un rol (uno de los dos).
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, { onDelete: "restrict" }),
    assigneeRoleId: uuid("assignee_role_id").references(() => roles.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "restrict" }),
    cancelReason: text("cancel_reason"),
    // El mismo formulario dos veces no duplica la tarea (0028).
    clientRequestId: uuid("client_request_id"),
  },
  (t) => [
    uniqueIndex("tasks_client_request_unique")
      .on(t.organizationId, t.clientRequestId)
      .where(sql`${t.clientRequestId} is not null`),
    unique("tasks_id_organization_unique").on(t.id, t.organizationId),
    index("tasks_resident_idx").on(t.residentId, t.createdAt),
    index("tasks_open_site_idx")
      .on(t.siteId, t.startsOn)
      .where(sql`${t.cancelledAt} is null`),
    foreignKey({
      name: "tasks_site_organization_fk",
      columns: [t.siteId, t.organizationId],
      foreignColumns: [sites.id, sites.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "tasks_resident_organization_fk",
      columns: [t.residentId, t.organizationId],
      foreignColumns: [residents.id, residents.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "tasks_shift_organization_fk",
      columns: [t.shiftId, t.organizationId],
      foreignColumns: [shifts.id, shifts.organizationId],
    }).onDelete("restrict"),
    check("tasks_recurrence_check", sql`${t.recurrence} in ('once', 'daily', 'weekly')`),
    check(
      "tasks_title_check",
      sql`length(btrim(${t.title})) between 1 and ${sql.raw(String(TASK_TITLE_MAX_LENGTH))}`,
    ),
    check(
      "tasks_notes_check",
      sql`${t.notes} is null or length(${t.notes}) <= ${sql.raw(String(TASK_NOTES_MAX_LENGTH))}`,
    ),
    check(
      "tasks_assignee_check",
      sql`(${t.assigneeUserId} is null) <> (${t.assigneeRoleId} is null)`,
    ),
    check(
      "tasks_cancel_check",
      sql`(${t.cancelledAt} is null) = (${t.cancelledBy} is null)
        and (${t.cancelledAt} is null) = (${t.cancelReason} is null)
        and (${t.cancelReason} is null or length(btrim(${t.cancelReason})) between 1 and ${sql.raw(String(TASK_REASON_MAX_LENGTH))})`,
    ),
    // Las ven y las marcan hechas quienes tienen tasks.complete; las crean y
    // cancelan quienes tienen tasks.manage.
    pgPolicy("tasks_select", {
      for: "select",
      to: appRole,
      using: sql`${inOrg} and ${systemOr("tasks.complete")}`,
    }),
    pgPolicy("tasks_insert", {
      for: "insert",
      to: appRole,
      withCheck: sql`${inOrg} and ${systemOr("tasks.manage")}`,
    }),
    pgPolicy("tasks_update", {
      for: "update",
      to: appRole,
      using: sql`${inOrg} and ${systemOr("tasks.manage")}`,
      withCheck: sql`${inOrg} and ${systemOr("tasks.manage")}`,
    }),
  ],
);

/** Cada vez que se hizo una tarea: una por tarea y fecha (la del turno, si tiene). */
export const taskCompletions = pgTable(
  "task_completions",
  {
    id: primaryId(),
    organizationId: organizationId(),
    taskId: uuid("task_id").notNull(),
    occurrenceOn: date("occurrence_on", { mode: "string" }).notNull(),
    completedBy: uuid("completed_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
    // Deshacer «hecha» (docs/decisions/0038): la marca queda sin efecto. Si
    // después se hace, la misma fila se vuelve a marcar (la clave única de
    // 0060 no cambia, así la versión anterior de la app sigue andando). El
    // historial completo queda en la auditoría.
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneBy: uuid("undone_by").references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    unique("task_completions_occurrence_unique").on(t.taskId, t.occurrenceOn),
    check("task_completions_undone_check", sql`(${t.undoneAt} is null) = (${t.undoneBy} is null)`),
    foreignKey({
      name: "task_completions_task_organization_fk",
      columns: [t.taskId, t.organizationId],
      foreignColumns: [tasks.id, tasks.organizationId],
    }).onDelete("restrict"),
    pgPolicy("task_completions_select", {
      for: "select",
      to: appRole,
      using: sql`${inOrg} and ${systemOr("tasks.complete")}`,
    }),
    pgPolicy("task_completions_insert", {
      for: "insert",
      to: appRole,
      withCheck: sql`${inOrg} and ${systemOr("tasks.complete")}`,
    }),
    // Se toca para deshacer (quien la marcó, o quien gestiona el cuidado) y
    // para volver a marcar una deshecha (cualquiera con tasks.complete). Una
    // política no compara el antes y el después: que solo se pueda pasar de
    // hecha a deshecha, y al revés, lo exige el trigger de 0063.
    pgPolicy("task_completions_update", {
      for: "update",
      to: appRole,
      using: sql`${inOrg} and ${systemOr("tasks.complete")} and (undone_at is not null or completed_by = (select app.current_user_id()) or (select app.current_user_can('care.manage')))`,
      // Queda a nombre de quien actúa: al deshacer, undone_by; al volver a marcar, completed_by.
      withCheck: sql`${inOrg} and ${systemOr("tasks.complete")} and ((select app.current_user_id()) is null or (undone_at is null and completed_by = (select app.current_user_id())) or (undone_at is not null and undone_by = (select app.current_user_id())))`,
    }),
  ],
);
