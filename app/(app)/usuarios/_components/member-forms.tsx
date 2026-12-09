"use client";

import { useActionState, useState } from "react";

import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import type { FormState } from "@/lib/forms";

import { resetPasswordAction, setMemberActiveAction, updateMemberAction } from "../actions";
import { PhoneField, RoleAndProfession, type SpecialtyOption } from "./role-fields";

/** Ficha de una persona: rol y datos, activar o desactivar, y contraseña provisoria. */
export function MemberForm({
  membershipId,
  defaults,
  shifts,
  specialties,
}: {
  membershipId: string;
  defaults: {
    roleKey: string;
    phone: string | null;
    profession: string | null;
    specialtyId: string | null;
    licenseNumber: string | null;
    usualShiftId: string | null;
  };
  shifts: { id: string; label: string }[];
  specialties: SpecialtyOption[];
}) {
  const [state, action] = useActionState<FormState, FormData>(
    updateMemberAction.bind(null, membershipId),
    null,
  );
  const values = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <RoleAndProfession
        state={state}
        defaults={defaults}
        defaultRole={defaults.roleKey}
        specialties={specialties}
      />
      <Field
        id="usualShiftId"
        label="Turno habitual"
        hint="Para el filtro “En turno ahora” de Empleados."
        error={state?.fieldErrors?.usualShiftId}
      >
        {(control) => (
          <Select
            {...control}
            name="usualShiftId"
            defaultValue={values?.usualShiftId ?? defaults.usualShiftId ?? ""}
          >
            <option value="">Sin turno fijo</option>
            {shifts.map((shift) => (
              <option key={shift.id} value={shift.id}>
                {shift.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <PhoneField state={state} defaults={defaults} />
      <FormMessage state={state} />
      <SubmitButton className="self-start">Guardar cambios</SubmitButton>
    </form>
  );
}

export function MemberStatusButton({
  membershipId,
  active,
  name,
}: {
  membershipId: string;
  active: boolean;
  name: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(
    setMemberActiveAction.bind(null, membershipId, !active),
    null,
  );
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <FormMessage state={state} />
      {active && !confirming ? (
        <Button
          variant="outline"
          className="self-start text-destructive"
          onClick={() => setConfirming(true)}
        >
          Desactivar a {name}
        </Button>
      ) : (
        <form action={action} className="flex flex-col gap-3">
          {active ? (
            <p className="text-sm leading-relaxed">
              {name} no va a poder entrar a la residencia. Su nombre queda en todo lo que registró.
              ¿Desactivar?
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant={active ? "destructive" : "primary"} pendingLabel="Guardando…">
              {active ? "Sí, desactivar" : "Reactivar"}
            </SubmitButton>
            {active ? (
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </div>
  );
}

export function ResetPasswordForm({
  membershipId,
  suggestedPassword,
}: {
  membershipId: string;
  suggestedPassword: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(
    resetPasswordAction.bind(null, membershipId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field
        id="temporaryPassword"
        label="Contraseña provisoria nueva"
        hint="Se cierran sus sesiones abiertas y, al entrar, elige una propia."
        error={state?.fieldErrors?.temporaryPassword}
      >
        {(control) => (
          <PasswordInput
            {...control}
            name="temporaryPassword"
            autoComplete="off"
            defaultValue={suggestedPassword}
          />
        )}
      </Field>
      <FormMessage state={state} />
      <SubmitButton variant="outline" className="self-start">
        Restablecer contraseña
      </SubmitButton>
    </form>
  );
}
