"use client";

import { useActionState } from "react";

import { Field } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import { RequestIdField } from "@/components/ui/request-id-field";
import { REFERENCE_RANGES, VITALS, type VitalKey } from "@/features/vitals/ranges";
import type { FormState } from "@/lib/forms";

import { recordVitalSignAction, resolveAlertAction, voidVitalSignAction } from "./actions";

// VITAL_NOTES_MAX_LENGTH (db/schema/care.ts): no se importa para no sumar el esquema al cliente.
const NOTES_MAX_LENGTH = 200;

/** "Esperable: 35,5 a 37,5 °C" como ayuda del campo, si la medida tiene rango. */
function rangeHint(key: VitalKey): string | undefined {
  const range = REFERENCE_RANGES[key];
  if (!range) return undefined;
  const format = (value: number) => String(value).replace(".", ",");
  return `Esperable: ${format(range.min)} a ${format(range.max)} ${VITALS[key].unit}.`;
}

function MeasureField({
  name,
  label,
  decimal,
  values,
  errors,
}: {
  name: VitalKey;
  label?: string;
  decimal?: boolean;
  values?: Record<string, string>;
  errors?: Partial<Record<string, string>>;
}) {
  const { unit } = VITALS[name];
  return (
    <Field
      id={name}
      label={`${label ?? VITALS[name].label} (${unit})`}
      hint={rangeHint(name)}
      error={errors?.[name]}
    >
      {(control) => (
        <Input
          {...control}
          name={name}
          inputMode={decimal ? "decimal" : "numeric"}
          autoComplete="off"
          maxLength={7}
          defaultValue={values?.[name] ?? ""}
        />
      )}
    </Field>
  );
}

/**
 * Cargar un control (B2): fecha y hora de la toma y las medidas que se
 * tomaron. Todas opcionales, pero al menos una.
 */
export function VitalSignForm({
  residentId,
  defaults,
}: {
  residentId: string;
  defaults: { date: string; time: string };
}) {
  const [state, action] = useActionState<FormState, FormData>(
    recordVitalSignAction.bind(null, residentId),
    null,
  );
  const values = state?.values;
  const errors = state?.fieldErrors;
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <FormMessage state={state} />
      <RequestIdField />
      <div className="grid grid-cols-2 gap-3">
        <Field id="measuredDate" label="Fecha" required error={errors?.measuredDate}>
          {(control) => (
            <Input
              {...control}
              name="measuredDate"
              type="date"
              defaultValue={values?.measuredDate ?? defaults.date}
              max={defaults.date}
            />
          )}
        </Field>
        <Field id="measuredTime" label="Hora" required error={errors?.measuredTime}>
          {(control) => (
            <Input
              {...control}
              name="measuredTime"
              type="time"
              defaultValue={values?.measuredTime ?? defaults.time}
            />
          )}
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">
        Completá solo lo que mediste. Se puede escribir con coma: 36,8.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <MeasureField name="weightKg" decimal values={values} errors={errors} />
        <MeasureField name="temperatureC" decimal values={values} errors={errors} />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Presión arterial</legend>
        <div className="grid grid-cols-2 gap-3">
          <MeasureField name="systolic" label="Máxima" values={values} errors={errors} />
          <MeasureField name="diastolic" label="Mínima" values={values} errors={errors} />
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <MeasureField name="heartRate" label="Pulso" values={values} errors={errors} />
        <MeasureField name="spo2" label="Saturación" values={values} errors={errors} />
        <MeasureField name="glucoseMgDl" values={values} errors={errors} />
      </div>
      <Field
        id="notes"
        label="Observación"
        hint="Por ejemplo: en ayunas, después de comer, con oxígeno."
        error={errors?.notes}
      >
        {(control) => (
          <Input
            {...control}
            name="notes"
            autoComplete="off"
            maxLength={NOTES_MAX_LENGTH}
            defaultValue={values?.notes ?? ""}
          />
        )}
      </Field>
      <div className="flex flex-col gap-2">
        <SubmitButton size="lg">Guardar control</SubmitButton>
        <p className="text-center text-[13px] text-muted-foreground">
          Se registra con tu usuario, fecha y hora. No se puede editar: si hay un error, se anula.
        </p>
      </div>
    </form>
  );
}

/** Anular un control con el motivo (como una atención: no se corrige). */
export function VoidVitalSignForm({ vitalSignId }: { vitalSignId: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    voidVitalSignAction.bind(null, vitalSignId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      <Field
        id={`voidReason-${vitalSignId}`}
        label="¿Por qué se anula?"
        required
        hint="Por ejemplo: era de otro paciente, se cargó dos veces."
        error={state?.fieldErrors?.voidReason}
      >
        {(control) => (
          <Input
            {...control}
            name="voidReason"
            autoComplete="off"
            maxLength={200}
            defaultValue={state?.values?.voidReason ?? ""}
          />
        )}
      </Field>
      <SubmitButton variant="outline" size="md" pendingLabel="Anulando…" className="self-start">
        Anular
      </SubmitButton>
    </form>
  );
}

/** Marcar una alerta como revisada, con una nota opcional (qué se hizo). */
export function ResolveAlertForm({ alertId }: { alertId: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    resolveAlertAction.bind(null, alertId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      <Field
        id={`resolutionNote-${alertId}`}
        label="¿Qué se hizo? (opcional)"
        hint="Por ejemplo: se avisó al médico, se repite el control a la tarde."
        error={state?.fieldErrors?.resolutionNote}
      >
        {(control) => (
          <Input
            {...control}
            name="resolutionNote"
            autoComplete="off"
            maxLength={NOTES_MAX_LENGTH}
            defaultValue={state?.values?.resolutionNote ?? ""}
          />
        )}
      </Field>
      <SubmitButton variant="outline" size="md" pendingLabel="Guardando…" className="self-start">
        Marcar como revisada
      </SubmitButton>
    </form>
  );
}
