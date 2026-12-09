"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { assignToCareTeam, removeFromCareTeam } from "@/features/care-team/service";
import { inTenant, runAction } from "@/lib/actions";
import { formValues, type FormState } from "@/lib/forms";

const id = z.uuid();

/** Sumar a un Profesional al equipo tratante (B1, 0035): Master y Administración. */
export async function assignCareTeamAction(
  residentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(residentId).success) return { error: "Elegí el paciente.", values };
  const userId = id.safeParse(values.userId);
  if (!userId.success) return { fieldErrors: { userId: "Elegí a quién sumar." }, values };
  const result = await runAction(
    "care.manage",
    async (context) => {
      await inTenant(context, (tx) =>
        assignToCareTeam(tx, context.tenant, { residentId, userId: userId.data }),
      );
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) {
    redirect(`/pacientes/${residentId}?tab=evoluciones&equipo=sumado#equipo` as Route);
  }
  return result;
}

/** Dar de baja a alguien del equipo tratante (queda en el historial). */
export async function removeCareTeamAction(
  assignmentId: string,
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  if (!id.safeParse(assignmentId).success) return { error: "Asignación inválida." };
  let residentId = "";
  const result = await runAction("care.manage", async (context) => {
    ({ residentId } = await inTenant(context, (tx) =>
      removeFromCareTeam(tx, context.tenant, assignmentId),
    ));
    return { success: "ok" };
  });
  if (result?.success) {
    redirect(`/pacientes/${residentId}?tab=evoluciones&equipo=quitado#equipo` as Route);
  }
  return result;
}
