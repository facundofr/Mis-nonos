"use client";

import { useState } from "react";

import { Field, Select } from "@/components/ui/field";
import { FieldMessage, Input } from "@/components/ui/input";
import { ROLE_DESCRIPTIONS } from "@/features/users/schemas";
import { ASSIGNABLE_ROLES, SYSTEM_ROLES } from "@/lib/auth/policy";
import type { FormState } from "@/lib/forms";

/*
 * Campos compartidos por los formularios de usuarios: el rol (con la
 * especialidad y la profesión del Profesional) y el teléfono.
 */

function RoleChooser({
  defaultValue,
  error,
  onChange,
}: {
  defaultValue?: string;
  error?: string;
  onChange?: (roleKey: string) => void;
}) {
  const names = Object.fromEntries(SYSTEM_ROLES.map((role) => [role.key, role.name]));
  // El Master no se elige: es una sola persona y su rol no cambia (0021).
  if (defaultValue === "master") {
    return (
      <div className="flex flex-col gap-1 rounded-xl border bg-muted/50 px-3.5 py-3">
        <input type="hidden" name="roleKey" value="master" />
        <span className="text-[15px] font-semibold">{names.master}</span>
        <span className="text-[13px] leading-snug text-muted-foreground">
          {ROLE_DESCRIPTIONS.master}
        </span>
      </div>
    );
  }
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? "rol-error" : undefined}>
      <legend className="mb-1.5 text-sm font-medium">Rol *</legend>
      {/* De menos a más permisos. */}
      {ASSIGNABLE_ROLES.map((key) => (
        <label
          key={key}
          className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card px-3.5 py-3 has-[:checked]:border-primary-ink has-[:checked]:bg-secondary"
        >
          <input
            type="radio"
            name="roleKey"
            value={key}
            defaultChecked={defaultValue === key}
            onChange={() => onChange?.(key)}
            className="mt-1 size-[18px] shrink-0 accent-primary-ink"
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-[15px] font-semibold">{names[key]}</span>
            <span className="text-[13px] leading-snug text-muted-foreground">
              {ROLE_DESCRIPTIONS[key]}
            </span>
          </span>
        </label>
      ))}
      {error ? (
        <FieldMessage id="rol-error" tone="error">
          {error}
        </FieldMessage>
      ) : null}
    </fieldset>
  );
}

export type ProfileDefaults = {
  phone?: string | null;
  profession?: string | null;
  specialtyId?: string | null;
  licenseNumber?: string | null;
};

/** Especialidades que se pueden elegir para un Profesional (las activas). */
export type SpecialtyOption = { id: string; name: string };

export function PhoneField({
  state,
  defaults,
}: {
  state: FormState<unknown>;
  defaults?: ProfileDefaults;
}) {
  return (
    <Field
      id="phone"
      label="Teléfono"
      hint="Opcional. Lo ve el resto del personal."
      error={state?.fieldErrors?.phone}
    >
      {(control) => (
        <Input
          {...control}
          name="phone"
          type="tel"
          inputMode="tel"
          defaultValue={state?.values?.phone ?? defaults?.phone ?? ""}
        />
      )}
    </Field>
  );
}

/**
 * El rol y, solo para Profesional, la especialidad y la profesión
 * (obligatorias) y la matrícula (docs/decisions/0021 y 0026). Con otro rol
 * esos campos no se muestran y se guardan vacíos.
 */
export function RoleAndProfession({
  state,
  defaults,
  defaultRole,
  specialties,
}: {
  state: FormState<unknown>;
  defaults?: ProfileDefaults;
  defaultRole: string;
  specialties: SpecialtyOption[];
}) {
  const values = state?.values;
  const [roleKey, setRoleKey] = useState(values?.roleKey ?? defaultRole);
  const isProfessional = roleKey === "profesional";
  return (
    <>
      <RoleChooser
        defaultValue={roleKey}
        error={state?.fieldErrors?.roleKey}
        onChange={setRoleKey}
      />
      {isProfessional ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="specialtyId"
            label="Especialidad"
            required
            hint="Sus evoluciones quedan en esta especialidad."
            error={state?.fieldErrors?.specialtyId}
            className="sm:col-span-2"
          >
            {(control) => (
              <Select
                {...control}
                name="specialtyId"
                defaultValue={values?.specialtyId ?? defaults?.specialtyId ?? ""}
              >
                <option value="">Elegí una especialidad</option>
                {specialties.map((specialty) => (
                  <option key={specialty.id} value={specialty.id}>
                    {specialty.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            id="profession"
            label="Profesión"
            required
            hint="Por ejemplo Kinesiólogo, Médica o Nutricionista."
            error={state?.fieldErrors?.profession}
          >
            {(control) => (
              <Input
                {...control}
                name="profession"
                defaultValue={values?.profession ?? defaults?.profession ?? ""}
              />
            )}
          </Field>
          <Field
            id="licenseNumber"
            label="Matrícula"
            hint="Opcional."
            error={state?.fieldErrors?.licenseNumber}
          >
            {(control) => (
              <Input
                {...control}
                name="licenseNumber"
                defaultValue={values?.licenseNumber ?? defaults?.licenseNumber ?? ""}
              />
            )}
          </Field>
        </div>
      ) : (
        <>
          <input type="hidden" name="profession" value="" />
          <input type="hidden" name="specialtyId" value="" />
          <input type="hidden" name="licenseNumber" value="" />
        </>
      )}
    </>
  );
}
