"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import { DISCHARGE_REASONS } from "@/features/residents/schemas";
import type { FormState } from "@/lib/forms";

import { dischargeAction, hospitalizeAction, returnFromHospitalAction } from "../actions";

/** Internación fuera, vuelta a la residencia y egreso (pantalla "Internación o egreso"). */
export function HospitalizeForm({ residentId, today }: { residentId: string; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    hospitalizeAction.bind(null, residentId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Field id="place" label="¿Dónde está internado/a?" required error={state?.fieldErrors?.place}>
        {(control) => (
          <Input
            {...control}
            name="place"
            placeholder="Hospital o clínica"
            defaultValue={state?.values?.place ?? ""}
          />
        )}
      </Field>
      <Field id="since" label="Desde" required error={state?.fieldErrors?.since}>
        {(control) => (
          <Input
            {...control}
            name="since"
            type="date"
            max={today}
            defaultValue={state?.values?.since ?? today}
          />
        )}
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="self-start">Marcar internado fuera</SubmitButton>
    </form>
  );
}

export function ReturnForm({ residentId, today }: { residentId: string; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    returnFromHospitalAction.bind(null, residentId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Field id="date" label="Volvió el" required error={state?.fieldErrors?.date}>
        {(control) => (
          <Input
            {...control}
            name="date"
            type="date"
            max={today}
            defaultValue={state?.values?.date ?? today}
          />
        )}
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="self-start">Volvió a la residencia</SubmitButton>
    </form>
  );
}

export function DischargeForm({ residentId, today }: { residentId: string; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    dischargeAction.bind(null, residentId),
    null,
  );
  const [confirming, setConfirming] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Field id="reason" label="Motivo" required error={state?.fieldErrors?.reason}>
        {(control) => (
          <Select {...control} name="reason" defaultValue={state?.values?.reason ?? ""}>
            <option value="" disabled>
              Elegí el motivo
            </option>
            {Object.entries(DISCHARGE_REASONS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field id="date" label="Fecha de egreso" required error={state?.fieldErrors?.date}>
        {(control) => (
          <Input
            {...control}
            name="date"
            type="date"
            max={today}
            defaultValue={state?.values?.date ?? today}
          />
        )}
      </Field>
      <Field id="notes" label="Observación" error={state?.fieldErrors?.notes}>
        {(control) => (
          <Textarea {...control} name="notes" rows={2} defaultValue={state?.values?.notes ?? ""} />
        )}
      </Field>
      <FormMessage state={state} />
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton variant="destructive">Sí, registrar el egreso</SubmitButton>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Cancelar
          </Button>
        </div>
      ) : (
        <Button
          variant="outline"
          className="self-start text-destructive"
          onClick={() => setConfirming(true)}
        >
          Registrar egreso
        </Button>
      )}
    </form>
  );
}
