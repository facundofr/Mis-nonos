"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { cancelTaskSchema, taskSchema } from "@/features/tasks/schemas";
import { cancelTask, completeTask, createTask, undoTaskCompletion } from "@/features/tasks/service";
import { inTenant, runAction } from "@/lib/actions";
import { clientRequestIdFrom, fieldErrorsFrom, formValues, type FormState } from "@/lib/forms";

const id = z.uuid();
/** La marca que la persona ve en pantalla: así no se deshace otra. */
const shownMark = z.object({ occurrenceOn: z.iso.date(), completedAt: z.iso.datetime() });

const tasksTab = (residentId: string, notice: string) =>
  `/pacientes/${residentId}?tab=tareas&tarea=${notice}#tareas` as Route;

/**
 * Crear una tarea (B4, 0036). Desde la ficha vuelve a la pestaña Tareas;
 * desde la pantalla de evolución se queda ahí (R4), para no perder la
 * evolución a medio escribir, y el formulario queda listo para otra.
 */
export async function createTaskAction(
  residentId: string,
  from: "ficha" | "evolucion",
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(residentId).success) return { error: "Elegí el paciente.", values };
  const parsed = taskSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };
  const result = await runAction(
    "tasks.manage",
    async (context) => {
      const createdId = await inTenant(context, (tx) =>
        createTask(tx, context.tenant, {
          ...parsed.data,
          residentId,
          clientRequestId: clientRequestIdFrom(formData),
        }),
      );
      return { success: "ok", values: { createdId } };
    },
    { values },
  );
  if (result?.success) {
    if (from !== "evolucion") redirect(tasksTab(residentId, "creada"));
    return {
      success: "Tarea creada: le aparece a quien la hace en «Tareas del turno».",
      values: result.values,
    };
  }
  return result;
}

/** Marcarla hecha (hoy, o en el turno en curso). */
export async function completeTaskAction(
  taskId: string,
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  if (!id.safeParse(taskId).success) return { error: "Tarea inválida." };
  let residentId = "";
  const result = await runAction("tasks.complete", async (context) => {
    ({ residentId } = await inTenant(context, (tx) => completeTask(tx, context.tenant, taskId)));
    return { success: "ok" };
  });
  if (result?.success) redirect(tasksTab(residentId, "hecha"));
  return result;
}

/** Deshacer «hecha» si fue un error (0038): quien la marcó o care.manage. */
export async function undoTaskCompletionAction(
  taskId: string,
  mark: { occurrenceOn: string; completedAt: string },
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  const shown = shownMark.safeParse(mark);
  if (!id.safeParse(taskId).success || !shown.success) return { error: "Tarea inválida." };
  const { occurrenceOn, completedAt } = shown.data;
  let residentId = "";
  const result = await runAction("tasks.complete", async (context) => {
    ({ residentId } = await inTenant(context, (tx) =>
      undoTaskCompletion(tx, context.tenant, taskId, {
        occurrenceOn,
        completedAt: new Date(completedAt),
      }),
    ));
    return { success: "ok" };
  });
  if (result?.success) redirect(tasksTab(residentId, "deshecha"));
  return result;
}

/** Cancelarla con el motivo (no se borra). */
export async function cancelTaskAction(
  taskId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(taskId).success) return { error: "Tarea inválida.", values };
  const parsed = cancelTaskSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };
  let residentId = "";
  const result = await runAction(
    "tasks.manage",
    async (context) => {
      ({ residentId } = await inTenant(context, (tx) =>
        cancelTask(tx, context.tenant, taskId, parsed.data),
      ));
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) redirect(tasksTab(residentId, "cancelada"));
  return result;
}
