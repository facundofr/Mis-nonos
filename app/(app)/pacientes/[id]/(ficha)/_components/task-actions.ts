"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { cancelTaskSchema, taskSchema } from "@/features/tasks/schemas";
import { cancelTask, completeTask, createTask } from "@/features/tasks/service";
import { inTenant, runAction } from "@/lib/actions";
import { clientRequestIdFrom, fieldErrorsFrom, formValues, type FormState } from "@/lib/forms";

const id = z.uuid();

const tasksTab = (residentId: string, notice: string) =>
  `/pacientes/${residentId}?tab=tareas&tarea=${notice}#tareas` as Route;

/** Crear una tarea desde la ficha (B4, 0036). */
export async function createTaskAction(
  residentId: string,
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
      await inTenant(context, (tx) =>
        createTask(tx, context.tenant, {
          ...parsed.data,
          residentId,
          clientRequestId: clientRequestIdFrom(formData),
        }),
      );
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) redirect(tasksTab(residentId, "creada"));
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
