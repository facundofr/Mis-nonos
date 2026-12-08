"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { snippetSchema } from "@/features/care/schemas";
import { createSnippet, moveSnippet, updateSnippet } from "@/features/care/service";
import { inTenant, runAction } from "@/lib/actions";
import { fieldErrorsFrom, formValues, type FormState } from "@/lib/forms";

const id = z.uuid();

/**
 * Agregar una frase frecuente a una especialidad, o cambiar su texto y si
 * está activa (D14 del roadmap). Las gestiona quien gestiona las
 * especialidades (care.manage); la base también lo exige.
 */
export async function saveSnippetAction(
  target: { snippetId: string } | { specialtyId: string },
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = formValues(formData);
  const targetId = "snippetId" in target ? target.snippetId : target.specialtyId;
  if (!id.safeParse(targetId).success) return { error: "Frase inválida.", values };
  const parsed = snippetSchema.safeParse(
    "snippetId" in target ? values : { ...values, active: "on" },
  );
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error), values };
  return runAction(
    "care.manage",
    async (context) => {
      await inTenant(context, (tx) =>
        "snippetId" in target
          ? updateSnippet(tx, context.tenant, target.snippetId, parsed.data)
          : createSnippet(tx, context.tenant, target.specialtyId, parsed.data).then(
              () => undefined,
            ),
      );
      refresh();
      // Sin `values`: al agregar, el formulario queda vacío para cargar la siguiente.
      return { success: "snippetId" in target ? "Cambios guardados." : "Frase agregada." };
    },
    { values },
  );
}

/** Sube o baja una frase dentro de su especialidad. */
export async function moveSnippetAction(
  snippetId: string,
  direction: "up" | "down",
): Promise<void> {
  if (!id.safeParse(snippetId).success) return;
  await runAction("care.manage", async (context) => {
    await inTenant(context, (tx) => moveSnippet(tx, context.tenant, snippetId, direction));
    refresh();
    return null;
  });
}
