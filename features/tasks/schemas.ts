import { z } from "zod";

import {
  TASK_NOTES_MAX_LENGTH,
  TASK_REASON_MAX_LENGTH,
  TASK_RECURRENCES,
  TASK_TITLE_MAX_LENGTH,
} from "@/db/schema/tasks";

/*
 * Validación de las tareas (B4 del roadmap, docs/decisions/0036). El
 * responsable llega como "user:<id>" o "role:<id>" (un solo campo).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = z.uuid();

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export const taskSchema = z
  .object({
    title: z.preprocess(
      text,
      z
        .string()
        .min(1, "Escribí qué hay que hacer.")
        .max(TASK_TITLE_MAX_LENGTH, `Como máximo ${TASK_TITLE_MAX_LENGTH} caracteres.`),
    ),
    notes: z.preprocess(
      text,
      z
        .string()
        .max(TASK_NOTES_MAX_LENGTH, `Como máximo ${TASK_NOTES_MAX_LENGTH} caracteres.`)
        .transform((value) => (value === "" ? null : value)),
    ),
    recurrence: z.enum(TASK_RECURRENCES, { error: "Elegí cada cuánto se repite." }),
    startsOn: z.preprocess(text, z.string().regex(ISO_DATE, "Elegí la fecha.")),
    shiftId: z.preprocess(text, z.string()),
    assignee: z.preprocess(text, z.string().min(1, "Elegí quién la hace.")),
  })
  .transform((value, context) => {
    const [kind, id] = value.assignee.split(":");
    if ((kind !== "user" && kind !== "role") || !UUID.safeParse(id).success) {
      context.addIssue({ code: "custom", path: ["assignee"], message: "Elegí quién la hace." });
      return z.NEVER;
    }
    if (value.shiftId !== "" && !UUID.safeParse(value.shiftId).success) {
      context.addIssue({
        code: "custom",
        path: ["shiftId"],
        message: "Elegí un turno de la lista.",
      });
      return z.NEVER;
    }
    return {
      title: value.title,
      notes: value.notes,
      recurrence: value.recurrence,
      startsOn: value.startsOn,
      shiftId: value.shiftId === "" ? null : value.shiftId,
      assigneeUserId: kind === "user" ? id! : null,
      assigneeRoleId: kind === "role" ? id! : null,
    };
  });
export type TaskInput = z.infer<typeof taskSchema>;

export const cancelTaskSchema = z.object({
  cancelReason: z.preprocess(
    text,
    z
      .string()
      .min(1, "Escribí por qué se cancela.")
      .max(TASK_REASON_MAX_LENGTH, `Como máximo ${TASK_REASON_MAX_LENGTH} caracteres.`),
  ),
});
export type CancelTaskInput = z.infer<typeof cancelTaskSchema>;
