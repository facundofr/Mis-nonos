"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useActionState } from "react";

import { CheckboxField, Field } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import type { FormState } from "@/lib/forms";

import { moveSnippetAction, saveSnippetAction } from "./actions";

// EVOLUTION_SNIPPET_MAX_LENGTH (db/schema/care.ts): no se importa para no sumar el esquema al cliente.
const SNIPPET_MAX_LENGTH = 200;

/** Agregar una frase a la especialidad elegida, o cambiar el texto y si está activa. */
export function SnippetForm({
  specialtyId,
  snippet,
}: {
  specialtyId: string;
  snippet?: { id: string; text: string; active: boolean };
}) {
  const [state, action] = useActionState<FormState, FormData>(
    saveSnippetAction.bind(null, snippet ? { snippetId: snippet.id } : { specialtyId }),
    null,
  );
  const prefix = snippet?.id ?? `nueva-${specialtyId}`;
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      <Field
        id={`${prefix}-texto`}
        label="Frase"
        required
        hint={snippet ? undefined : "Corta, como se escribiría en la evolución."}
        error={state?.fieldErrors?.text}
      >
        {(control) => (
          <Input
            {...control}
            name="text"
            autoComplete="off"
            maxLength={SNIPPET_MAX_LENGTH}
            defaultValue={state?.values?.text ?? snippet?.text ?? ""}
          />
        )}
      </Field>
      {snippet ? (
        <CheckboxField
          name="active"
          label="Activa"
          description="Si la desactivás, deja de aparecer al evolucionar."
          defaultChecked={state?.values ? state.values.active === "on" : snippet.active}
        />
      ) : null}
      <SubmitButton size="md" variant={snippet ? "outline" : "primary"} className="self-start">
        {snippet ? "Guardar" : "Agregar frase"}
      </SubmitButton>
    </form>
  );
}

/** Subir y bajar una frase en la lista de su especialidad. */
export function SnippetMoveButtons({
  snippetId,
  first,
  last,
  text,
}: {
  snippetId: string;
  first: boolean;
  last: boolean;
  text: string;
}) {
  const buttonClass =
    "flex size-10 items-center justify-center rounded-lg border bg-card text-muted-foreground hover:bg-muted disabled:opacity-40";
  return (
    <div className="flex shrink-0 gap-1">
      <form action={moveSnippetAction.bind(null, snippetId, "up")}>
        <button
          type="submit"
          disabled={first}
          aria-label={`Subir «${text}»`}
          className={buttonClass}
        >
          <ArrowUp aria-hidden="true" className="size-4" />
        </button>
      </form>
      <form action={moveSnippetAction.bind(null, snippetId, "down")}>
        <button
          type="submit"
          disabled={last}
          aria-label={`Bajar «${text}»`}
          className={buttonClass}
        >
          <ArrowDown aria-hidden="true" className="size-4" />
        </button>
      </form>
    </div>
  );
}
