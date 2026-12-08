"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";

import { evolutionSchema } from "@/features/care/schemas";
import { recordEvolution } from "@/features/care/service";
import { inTenant, runAction } from "@/lib/actions";
import { clientRequestIdFrom, fieldErrorsFrom, formValues, type FormState } from "@/lib/forms";

const id = z.uuid();

/**
 * Guardar una evolución (docs/decisions/0026) y volver a la ronda, que
 * ofrece el siguiente paciente que falta.
 */
export async function recordEvolutionAction(
  residentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  if (!id.safeParse(residentId).success) return { error: "Elegí el paciente.", values };
  const parsed = evolutionSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };

  const result = await runAction(
    "care.record",
    async (context) => {
      await inTenant(context, (tx) =>
        recordEvolution(tx, context.tenant, {
          ...parsed.data,
          residentId,
          clientRequestId: clientRequestIdFrom(formData),
        }),
      );
      return { success: "ok" };
    },
    { values },
  );
  if (result?.success) redirect(`/evoluciones?guardada=${residentId}` as Route);
  return result;
}
