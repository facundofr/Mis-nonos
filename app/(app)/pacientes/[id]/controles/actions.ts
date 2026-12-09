"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { resolveAlertSchema } from "@/features/alerts/schemas";
import { resolveAlert } from "@/features/alerts/service";
import { vitalSignSchema, voidVitalSignSchema } from "@/features/vitals/schemas";
import { recordVitalSign, voidVitalSign } from "@/features/vitals/service";
import { inTenant, runAction } from "@/lib/actions";
import { clientRequestIdFrom, fieldErrorsFrom, formValues, type FormState } from "@/lib/forms";

const id = z.uuid();

/** Cargar un control desde la ficha (pestaña Controles) y volver a ella. */
export async function recordVitalSignAction(
  residentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(residentId).success) return { error: "Elegí el paciente.", values };
  const parsed = vitalSignSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };

  let vitalSignId = "";
  const result = await runAction(
    "vitals.record",
    async (context) => {
      vitalSignId = await inTenant(context, (tx) =>
        recordVitalSign(tx, context.tenant, {
          ...parsed.data,
          residentId,
          clientRequestId: clientRequestIdFrom(formData),
        }),
      );
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) {
    redirect(`/pacientes/${residentId}?tab=controles&cargado=${vitalSignId}` as Route);
  }
  return result;
}

/** Anular un control con el motivo (no se corrige). */
export async function voidVitalSignAction(
  vitalSignId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(vitalSignId).success) return { error: "Control inválido.", values };
  const parsed = voidVitalSignSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };
  let residentId = "";
  const result = await runAction(
    "vitals.record",
    async (context) => {
      ({ residentId } = await inTenant(context, (tx) =>
        voidVitalSign(tx, context.tenant, vitalSignId, parsed.data),
      ));
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) redirect(`/pacientes/${residentId}/controles?anulado=1` as Route);
  return result;
}

/** Master o Administración marcan una alerta como revisada (A4, 0034). */
export async function resolveAlertAction(
  alertId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(alertId).success) return { error: "Alerta inválida.", values };
  const parsed = resolveAlertSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };
  let residentId = "";
  const result = await runAction(
    "care.manage",
    async (context) => {
      ({ residentId } = await inTenant(context, (tx) =>
        resolveAlert(tx, context.tenant, alertId, parsed.data),
      ));
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) redirect(`/pacientes/${residentId}/controles?revisada=1#alertas` as Route);
  return result;
}
