"use client";

import { X } from "lucide-react";
import { useActionState } from "react";

import { Field } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import type { FormState } from "@/lib/forms";

import { addAllergyAction, discardAllergyAction } from "../actions";

/** Alergias en la ficha: agregar una y descartar la cargada por error. */
export function AllergyForm({ residentId }: { residentId: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    addAllergyAction.bind(null, residentId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate key={state?.success}>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem]">
        <Field id="substance" label="Alergia a" error={state?.fieldErrors?.substance}>
          {(control) => (
            <Input
              {...control}
              name="substance"
              placeholder="Por ejemplo, penicilina"
              defaultValue={state?.error ? state.values?.substance : ""}
            />
          )}
        </Field>
        <Field id="reaction" label="Reacción" error={state?.fieldErrors?.reaction}>
          {(control) => (
            <Input
              {...control}
              name="reaction"
              placeholder="Por ejemplo, ronchas"
              defaultValue={state?.error ? state.values?.reaction : ""}
            />
          )}
        </Field>
        <Field id="severity" label="Gravedad" error={state?.fieldErrors?.severity}>
          {(control) => (
            <Input
              {...control}
              name="severity"
              placeholder="Leve, grave…"
              defaultValue={state?.error ? state.values?.severity : ""}
            />
          )}
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="outline" size="md" className="self-start">
        Agregar alergia
      </SubmitButton>
    </form>
  );
}

export function DiscardAllergyButton({
  residentId,
  allergyId,
  substance,
}: {
  residentId: string;
  allergyId: string;
  substance: string;
}) {
  return (
    <form action={discardAllergyAction.bind(null, residentId, allergyId)}>
      <button
        type="submit"
        aria-label={`Descartar la alergia a ${substance} (cargada por error)`}
        className="flex size-8 items-center justify-center rounded-full text-current hover:bg-black/10"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </form>
  );
}
