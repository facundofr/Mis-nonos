"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { CheckboxField, Field, Select } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import { RELATIONSHIPS } from "@/features/residents/schemas";
import type { FormState } from "@/lib/forms";

import { removeContactAction, type ContactReturn } from "../actions";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export interface ContactDefaults {
  name: string;
  relationship: string | null;
  nationalId: string | null;
  address: string | null;
  phonePrimary: string | null;
  phoneMobile: string | null;
  phoneWork: string | null;
  whatsapp: boolean;
  email: string | null;
  emergencyPriority: number | null;
  isAdmissionResponsible: boolean;
  isLegalRepresentative: boolean;
  canReceiveInfo: boolean;
  canPickUp: boolean;
  availabilityNotes: string | null;
}

/** Contacto (diseño ContactoForm, con los campos de la v2.2 de F.7). */
export function ContactForm({
  action,
  defaults,
  otherContacts,
  responsibleByDefault,
}: {
  action: Action;
  defaults?: ContactDefaults;
  /** Los demás contactos, para elegir el orden en emergencias. */
  otherContacts: { name: string; emergencyPriority: number | null }[];
  responsibleByDefault?: boolean;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(action, null);
  const values = state?.values;
  const [responsible, setResponsible] = useState(
    values
      ? values.isAdmissionResponsible === "on"
      : (defaults?.isAdmissionResponsible ?? responsibleByDefault ?? false),
  );
  const text = (key: keyof ContactDefaults) => {
    if (values && key in values) return values[key];
    const current = defaults?.[key];
    return current === null || current === undefined || typeof current === "boolean"
      ? ""
      : String(current);
  };
  const checked = (key: keyof ContactDefaults, fallback: boolean) =>
    values ? values[key] === "on" : ((defaults?.[key] as boolean | undefined) ?? fallback);
  const error = (key: string) => state?.fieldErrors?.[key];
  const usedPriorities = otherContacts
    .map((contact) => contact.emergencyPriority)
    .filter((priority): priority is number => priority !== null);
  const nextPriority = usedPriorities.length > 0 ? Math.max(...usedPriorities) + 1 : 1;
  const priorityOptions = Array.from(
    { length: Math.max(nextPriority, otherContacts.length + 1) },
    (_, index) => index + 1,
  );
  const defaultPriority = defaults
    ? defaults.emergencyPriority === null
      ? ""
      : String(defaults.emergencyPriority)
    : String(responsibleByDefault ? 1 : nextPriority);

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <Field id="name" label="Nombre y apellido" required error={error("name")}>
        {(control) => (
          <Input {...control} name="name" autoComplete="off" defaultValue={text("name")} />
        )}
      </Field>
      <Field id="relationship" label="Vínculo" error={error("relationship")}>
        {(control) => (
          <Select {...control} name="relationship" defaultValue={text("relationship")}>
            <option value="">Sin indicar</option>
            {RELATIONSHIPS.map((relationship) => (
              <option key={relationship} value={relationship}>
                {relationship}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card px-3.5 py-3">
        <input
          type="checkbox"
          name="isAdmissionResponsible"
          checked={responsible}
          onChange={(event) => setResponsible(event.target.checked)}
          className="mt-0.5 size-[18px] shrink-0 accent-primary-ink"
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-[15px] font-medium">Responsable de la internación</span>
          <span className="text-[13px] leading-snug text-muted-foreground">
            Quien firma la ficha de ingreso y los formularios de PAMI. Hay uno por paciente: si
            marcás a otro, deja de serlo el anterior.
          </span>
        </span>
      </label>
      {responsible ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="nationalId" label="DNI del responsable" required error={error("nationalId")}>
            {(control) => (
              <Input
                {...control}
                name="nationalId"
                inputMode="numeric"
                defaultValue={text("nationalId")}
              />
            )}
          </Field>
          <Field id="address" label="Domicilio del responsable" required error={error("address")}>
            {(control) => <Input {...control} name="address" defaultValue={text("address")} />}
          </Field>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="phoneMobile" label="Celular" error={error("phoneMobile")}>
          {(control) => (
            <Input {...control} name="phoneMobile" type="tel" defaultValue={text("phoneMobile")} />
          )}
        </Field>
        <Field id="phonePrimary" label="Teléfono" error={error("phonePrimary")}>
          {(control) => (
            <Input
              {...control}
              name="phonePrimary"
              type="tel"
              defaultValue={text("phonePrimary")}
            />
          )}
        </Field>
        <Field id="phoneWork" label="Laboral" error={error("phoneWork")}>
          {(control) => (
            <Input {...control} name="phoneWork" type="tel" defaultValue={text("phoneWork")} />
          )}
        </Field>
      </div>
      <CheckboxField
        name="whatsapp"
        label="Tiene WhatsApp en el celular"
        defaultChecked={checked("whatsapp", false)}
      />
      <Field id="email" label="Email" error={error("email")}>
        {(control) => (
          <Input
            {...control}
            name="email"
            type="email"
            autoCapitalize="none"
            defaultValue={text("email")}
          />
        )}
      </Field>
      <Field
        id="emergencyPriority"
        label="Orden para emergencias"
        error={error("emergencyPriority")}
      >
        {(control) => (
          <Select
            {...control}
            name="emergencyPriority"
            defaultValue={values?.emergencyPriority ?? defaultPriority}
          >
            {priorityOptions.map((priority) => {
              const taken = otherContacts.find((contact) => contact.emergencyPriority === priority);
              return (
                <option key={priority} value={priority}>
                  {priority}.º
                  {taken ? ` (hoy: ${taken.name})` : priority === 1 ? " — llamar primero" : ""}
                </option>
              );
            })}
            <option value="">No es contacto de emergencia</option>
          </Select>
        )}
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Autorizaciones</legend>
        <CheckboxField
          name="canReceiveInfo"
          label="Recibe información sobre el paciente"
          defaultChecked={checked("canReceiveInfo", true)}
        />
        <CheckboxField
          name="canPickUp"
          label="Puede retirarlo/a de la residencia"
          defaultChecked={checked("canPickUp", false)}
        />
        <CheckboxField
          name="isLegalRepresentative"
          label="Referente legal"
          description="Apoderado o representante legal. Puede ser o no el responsable."
          defaultChecked={checked("isLegalRepresentative", false)}
        />
      </fieldset>
      <Field
        id="availabilityNotes"
        label="Observaciones"
        hint="Por ejemplo: no llamar antes de las 8."
        error={error("availabilityNotes")}
      >
        {(control) => (
          <Input {...control} name="availabilityNotes" defaultValue={text("availabilityNotes")} />
        )}
      </Field>
      <CheckboxField
        name="verified"
        label="Verifiqué estos datos hoy con la familia"
        defaultChecked={!defaults}
      />

      <FormMessage state={state} />
      <SubmitButton className="self-stretch sm:self-start">Guardar contacto</SubmitButton>
    </form>
  );
}

export function RemoveContactButton({
  residentId,
  contactId,
  back,
  name,
}: {
  residentId: string;
  contactId: string;
  back: ContactReturn;
  name: string;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button
        variant="ghost"
        size="md"
        className="text-destructive"
        onClick={() => setConfirming(true)}
      >
        Quitar contacto
      </Button>
    );
  }
  return (
    <form
      action={removeContactAction.bind(null, residentId, contactId, back)}
      className="flex flex-wrap items-center gap-2"
    >
      <span className="text-sm">¿Quitar a {name}? Queda en el historial.</span>
      <SubmitButton variant="destructive" size="md" pendingLabel="Quitando…">
        Sí, quitar
      </SubmitButton>
      <Button variant="ghost" size="md" onClick={() => setConfirming(false)}>
        Cancelar
      </Button>
    </form>
  );
}
