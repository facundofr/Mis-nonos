"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { Field, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { RequestIdField } from "@/components/ui/request-id-field";
import { Input } from "@/components/ui/input";
import { appendSnippet } from "@/features/care/snippets";
import type { FormState } from "@/lib/forms";

import { recordEvolutionAction } from "./actions";

// ENCOUNTER_TEXT_MAX_LENGTH (db/schema/care.ts): no se importa para no sumar el esquema al cliente.
const TEXT_MAX_LENGTH = 4000;

/*
 * El borrador de la evolución queda en la pestaña (sessionStorage, se borra
 * al cerrarla): si se corta la conexión al guardar, el texto no se pierde.
 * No se usa localStorage: en un equipo compartido quedaría el texto clínico.
 */
const draftKey = (residentId: string) => `evolucion:${residentId}`;

/** Borra el borrador cuando la evolución ya quedó guardada. */
export function ClearDraft({ residentId }: { residentId: string }) {
  useEffect(() => {
    sessionStorage.removeItem(draftKey(residentId));
  }, [residentId]);
  return null;
}

/**
 * Evolución de un paciente (docs/decisions/0026): el texto, las
 * indicaciones y el próximo control. La fecha y la hora son las de cuando se
 * abrió la pantalla (el comienzo de la visita), salvo que se cambien. Sobre
 * el texto, las frases frecuentes de la especialidad (D14): un toque las
 * suma al final, sin enviar nada.
 */
export function EvolutionForm({
  residentId,
  specialtyName,
  snippets = [],
  defaults,
}: {
  residentId: string;
  specialtyName: string;
  snippets?: { id: string; text: string }[];
  defaults: { date: string; time: string };
}) {
  const [state, action] = useActionState<FormState, FormData>(
    recordEvolutionAction.bind(null, residentId),
    null,
  );
  const values = state?.values;
  const errors = state?.fieldErrors;
  const notes = useRef<HTMLTextAreaElement>(null);
  const [snippetStatus, setSnippetStatus] = useState<{ text: string; full: boolean } | null>(null);

  // No enfoca el texto: en el teléfono abriría el teclado entre frase y frase.
  function addSnippet(snippet: string) {
    const field = notes.current;
    if (!field) return;
    const next = appendSnippet(field.value, snippet);
    if (next.length > TEXT_MAX_LENGTH) {
      setSnippetStatus({ text: "No entra: el texto llegó al máximo.", full: true });
      return;
    }
    field.value = next;
    field.scrollTop = field.scrollHeight;
    sessionStorage.setItem(draftKey(residentId), next);
    setSnippetStatus({ text: `Se agregó: ${snippet}`, full: false });
  }

  useEffect(() => {
    const field = notes.current;
    if (!field || field.value) return;
    const draft = sessionStorage.getItem(draftKey(residentId));
    if (draft) field.value = draft;
  }, [residentId]);

  const whenChanged =
    Boolean(errors?.occurredDate || errors?.occurredTime) ||
    (values?.occurredDate !== undefined && values.occurredDate !== defaults.date);

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <FormMessage state={state} />
      <RequestIdField />
      <Field
        id="notes"
        label={`Evolución de ${specialtyName}`}
        required
        hint="Qué viste y qué hiciste en la visita."
        error={errors?.notes}
      >
        {(control) => (
          <>
            {snippets.length > 0 ? (
              <div role="group" aria-labelledby="frases-titulo" className="flex flex-col gap-1.5">
                <p id="frases-titulo" className="text-[13px] text-muted-foreground">
                  Frases frecuentes: tocá una para sumarla al final.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {snippets.map((snippet) => (
                    <button
                      key={snippet.id}
                      type="button"
                      onClick={() => addSnippet(snippet.text)}
                      className="min-h-9 max-w-full rounded-full border bg-card px-3 py-1.5 text-left text-sm leading-snug hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
                    >
                      <span className="sr-only">Agregar: </span>
                      {snippet.text}
                    </button>
                  ))}
                </div>
                <p
                  aria-live="polite"
                  className={snippetStatus?.full ? "text-[13px] text-destructive" : "sr-only"}
                >
                  {snippetStatus?.text}
                </p>
              </div>
            ) : null}
            <Textarea
              {...control}
              ref={notes}
              name="notes"
              rows={9}
              maxLength={TEXT_MAX_LENGTH}
              defaultValue={values?.notes ?? ""}
              onInput={(event) =>
                sessionStorage.setItem(draftKey(residentId), event.currentTarget.value)
              }
            />
          </>
        )}
      </Field>
      <Field
        id="instructions"
        label="Indicaciones"
        hint="Opcional. Lo que tiene que hacer el personal hasta la próxima visita."
        error={errors?.instructions}
      >
        {(control) => (
          <Textarea
            {...control}
            name="instructions"
            rows={3}
            maxLength={TEXT_MAX_LENGTH}
            defaultValue={values?.instructions ?? ""}
          />
        )}
      </Field>
      <Field
        id="nextControlOn"
        label="Próximo control"
        hint="Opcional. Aparece en la agenda de Inicio."
        error={errors?.nextControlOn}
      >
        {(control) => (
          <Input
            {...control}
            name="nextControlOn"
            type="date"
            defaultValue={values?.nextControlOn ?? ""}
            min={defaults.date}
          />
        )}
      </Field>
      <details open={whenChanged || undefined} className="group rounded-[10px] border bg-card">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3.5 text-sm">
          <span>
            Fecha y hora: <b>hoy {defaults.time}</b>
          </span>
          <span className="font-medium text-primary-ink group-open:hidden">Cambiar</span>
        </summary>
        <div className="grid grid-cols-2 gap-3 p-3.5 pt-1">
          <Field id="occurredDate" label="Fecha" required error={errors?.occurredDate}>
            {(control) => (
              <Input
                {...control}
                name="occurredDate"
                type="date"
                defaultValue={values?.occurredDate ?? defaults.date}
                max={defaults.date}
              />
            )}
          </Field>
          <Field id="occurredTime" label="Hora" required error={errors?.occurredTime}>
            {(control) => (
              <Input
                {...control}
                name="occurredTime"
                type="time"
                defaultValue={values?.occurredTime ?? defaults.time}
              />
            )}
          </Field>
        </div>
      </details>
      <div className="flex flex-col gap-2">
        <SubmitButton size="lg" pendingLabel="Guardando…">
          Guardar evolución
        </SubmitButton>
        <p className="text-center text-[13px] text-muted-foreground">
          Queda con tu usuario y {specialtyName}. No se edita: si hay un error, se anula y se
          escribe de nuevo.
        </p>
      </div>
    </form>
  );
}
