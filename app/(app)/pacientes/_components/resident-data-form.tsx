"use client";

import { useActionState, useState } from "react";

import { CheckboxField, Field, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import { COVERAGE_TYPES, MODALITIES } from "@/features/residents/schemas";
import type { FormState } from "@/lib/forms";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export interface ResidentDefaults {
  firstName: string;
  lastName: string;
  nationalId: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  previousAddress: string | null;
  roomLabel: string | null;
  admissionDate: string | null;
  referralInstitution: string | null;
  admissionModality: string;
  coverageType: string;
  coverageName: string | null;
  coverageMemberNumber: string | null;
  coveragePlan: string | null;
  primaryPhysicianName: string | null;
  primaryPhysicianPhone: string | null;
  specialInstructions: string | null;
  nationalIdInCustody: boolean;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4 rounded-[14px] border bg-card p-5">
      <legend className="float-left mb-1 text-base font-semibold">{title}</legend>
      <div className="clear-both flex flex-col gap-4">{children}</div>
    </fieldset>
  );
}

/**
 * Datos del paciente: paso 1 del ingreso y "Editar paciente" (DC-13). Nombre
 * y apellido van separados (F.7).
 */
export function ResidentDataForm({
  action,
  defaults,
  version,
  submitLabel,
  today,
}: {
  action: Action;
  defaults?: ResidentDefaults;
  version?: number;
  submitLabel: string;
  today: string;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(action, null);
  const [modality, setModality] = useState(defaults?.admissionModality ?? "pami");
  const value = (key: keyof ResidentDefaults) => {
    if (state?.values && key in state.values) return state.values[key];
    const current = defaults?.[key];
    return current === null || current === undefined || typeof current === "boolean" ? "" : current;
  };
  const error = (key: string) => state?.fieldErrors?.[key];

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {version !== undefined ? <input type="hidden" name="version" value={version} /> : null}

      <Section title="Paciente">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="firstName" label="Nombre" required error={error("firstName")}>
            {(control) => (
              <Input
                {...control}
                name="firstName"
                autoComplete="off"
                defaultValue={value("firstName")}
              />
            )}
          </Field>
          <Field id="lastName" label="Apellido" required error={error("lastName")}>
            {(control) => (
              <Input
                {...control}
                name="lastName"
                autoComplete="off"
                defaultValue={value("lastName")}
              />
            )}
          </Field>
          <Field id="nationalId" label="DNI" error={error("nationalId")}>
            {(control) => (
              <Input
                {...control}
                name="nationalId"
                inputMode="numeric"
                defaultValue={value("nationalId")}
              />
            )}
          </Field>
          <Field id="birthDate" label="Nacimiento" error={error("birthDate")}>
            {(control) => (
              <Input
                {...control}
                name="birthDate"
                type="date"
                max={today}
                defaultValue={value("birthDate")}
              />
            )}
          </Field>
        </div>
        <Field id="birthPlace" label="Lugar de nacimiento" error={error("birthPlace")}>
          {(control) => <Input {...control} name="birthPlace" defaultValue={value("birthPlace")} />}
        </Field>
        <Field id="previousAddress" label="Domicilio anterior" error={error("previousAddress")}>
          {(control) => (
            <Input {...control} name="previousAddress" defaultValue={value("previousAddress")} />
          )}
        </Field>
      </Section>

      <Section title="Ingreso">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="admissionDate"
            label="Fecha de ingreso"
            required
            error={error("admissionDate")}
          >
            {(control) => (
              <Input
                {...control}
                name="admissionDate"
                type="date"
                defaultValue={value("admissionDate") || today}
              />
            )}
          </Field>
          <Field id="roomLabel" label="Habitación" error={error("roomLabel")}>
            {(control) => <Input {...control} name="roomLabel" defaultValue={value("roomLabel")} />}
          </Field>
        </div>
        <Field
          id="referralInstitution"
          label="Institución que lo deriva"
          error={error("referralInstitution")}
        >
          {(control) => (
            <Input
              {...control}
              name="referralInstitution"
              defaultValue={value("referralInstitution")}
            />
          )}
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">Modalidad *</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(MODALITIES).map(([key, label]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-3 rounded-xl border bg-card px-3.5 py-3 has-[:checked]:border-primary-ink has-[:checked]:bg-secondary"
              >
                <input
                  type="radio"
                  name="admissionModality"
                  value={key}
                  checked={modality === key}
                  onChange={() => setModality(key)}
                  className="size-[18px] accent-primary-ink"
                />
                <span className="text-[15px] font-medium">{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title="Cobertura">
        <Field id="coverageType" label="Cobertura" error={error("coverageType")}>
          {(control) => (
            <Select
              {...control}
              name="coverageType"
              key={modality}
              defaultValue={modality === "pami" ? "pami" : value("coverageType") || "obra_social"}
            >
              {Object.entries(COVERAGE_TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {modality === "private" ? (
          <Field id="coverageName" label="Obra social o prepaga" error={error("coverageName")}>
            {(control) => (
              <Input {...control} name="coverageName" defaultValue={value("coverageName")} />
            )}
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="coverageMemberNumber"
            label={modality === "pami" ? "N.º de beneficiario PAMI" : "N.º de afiliado"}
            error={error("coverageMemberNumber")}
          >
            {(control) => (
              <Input
                {...control}
                name="coverageMemberNumber"
                defaultValue={value("coverageMemberNumber")}
              />
            )}
          </Field>
          <Field id="coveragePlan" label="Plan" error={error("coveragePlan")}>
            {(control) => (
              <Input {...control} name="coveragePlan" defaultValue={value("coveragePlan")} />
            )}
          </Field>
        </div>
        <CheckboxField
          name="nationalIdInCustody"
          label="DNI original en custodia de la residencia"
          defaultChecked={
            state?.values
              ? state.values.nationalIdInCustody === "on"
              : (defaults?.nationalIdInCustody ?? false)
          }
        />
      </Section>

      <Section title="Cuidados">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="primaryPhysicianName"
            label="Médico de cabecera"
            error={error("primaryPhysicianName")}
          >
            {(control) => (
              <Input
                {...control}
                name="primaryPhysicianName"
                defaultValue={value("primaryPhysicianName")}
              />
            )}
          </Field>
          <Field
            id="primaryPhysicianPhone"
            label="Teléfono del médico"
            error={error("primaryPhysicianPhone")}
          >
            {(control) => (
              <Input
                {...control}
                name="primaryPhysicianPhone"
                type="tel"
                defaultValue={value("primaryPhysicianPhone")}
              />
            )}
          </Field>
        </div>
        <Field
          id="specialInstructions"
          label="Indicaciones especiales"
          hint="Por ejemplo, dieta de textura blanda o directivas anticipadas documentadas."
          error={error("specialInstructions")}
        >
          {(control) => (
            <Textarea
              {...control}
              name="specialInstructions"
              rows={3}
              defaultValue={value("specialInstructions")}
            />
          )}
        </Field>
      </Section>

      <FormMessage state={state} />
      <SubmitButton className="self-stretch sm:self-start">{submitLabel}</SubmitButton>
    </form>
  );
}
