"use client";

import { Check, Copy } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useActionState, useState } from "react";

import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { FieldMessage, Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import type { FormState } from "@/lib/forms";

import {
  createWithEmailAction,
  createWithoutEmailAction,
  inviteAction,
  type CreatedWithEmailResult,
  type InvitationResult,
} from "../actions";
import { CopyLink } from "./copy-link";
import { PhoneField, RoleAndProfession, type SpecialtyOption } from "./role-fields";

/**
 * Agregar usuario con email (docs/decisions/0018): la app genera una
 * contraseña provisoria y se la manda; al primer ingreso elige una propia.
 */
export function CreateWithEmailForm({ specialties }: { specialties: SpecialtyOption[] }) {
  const [state, action] = useActionState<FormState<CreatedWithEmailResult>, FormData>(
    createWithEmailAction,
    null,
  );
  const [copied, setCopied] = useState(false);
  if (state?.data) {
    const { data } = state;
    return (
      <div className="flex flex-col gap-4">
        <Notice tone={data.emailSent ? "success" : "warning"}>{state.success}</Notice>
        {data.temporaryPassword ? (
          <div className="flex flex-col gap-2 rounded-lg border bg-muted/50 p-3">
            <span className="text-[13px] font-medium">Contraseña provisoria de {data.email}</span>
            <code className="font-mono text-lg tracking-wide">{data.temporaryPassword}</code>
            <Button
              variant="outline"
              size="md"
              className="self-start"
              onClick={async () => {
                await navigator.clipboard.writeText(data.temporaryPassword ?? "");
                setCopied(true);
              }}
            >
              {copied ? (
                <Check aria-hidden="true" className="size-4" />
              ) : (
                <Copy aria-hidden="true" className="size-4" />
              )}
              {copied ? "Copiada" : "Copiar contraseña"}
            </Button>
            <FieldMessage>
              No se vuelve a mostrar. Si se pierde, generá otra desde su ficha.
            </FieldMessage>
          </div>
        ) : null}
        <p className="text-sm leading-relaxed text-muted-foreground">
          Entra en la app con su email y esa contraseña. Al primer ingreso elige una propia.
        </p>
        <Link
          href={`/usuarios/${data.membershipId}` as Route}
          className="self-start text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
        >
          Ver su ficha
        </Link>
      </div>
    );
  }
  const values = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field id="name" label="Nombre y apellido" required error={state?.fieldErrors?.name}>
        {(control) => (
          <Input {...control} name="name" autoComplete="off" defaultValue={values?.name ?? ""} />
        )}
      </Field>
      <Field
        id="email"
        label="Email"
        required
        hint="Le llega una contraseña provisoria a este email."
        error={state?.fieldErrors?.email}
      >
        {(control) => (
          <Input
            {...control}
            name="email"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={values?.email ?? ""}
          />
        )}
      </Field>
      <PhoneField state={state} />
      <RoleAndProfession state={state} defaultRole="asistente" specialties={specialties} />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Creando…">Crear usuario y mandar contraseña</SubmitButton>
    </form>
  );
}

export function InviteForm({ specialties }: { specialties: SpecialtyOption[] }) {
  const [state, action] = useActionState<FormState<InvitationResult>, FormData>(inviteAction, null);
  if (state?.data) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone={state.data.emailSent ? "success" : "warning"}>{state.success}</Notice>
        <p className="text-sm leading-relaxed text-muted-foreground">
          La persona recibe un email para crear su contraseña. Si no le llega, mandale el enlace por
          WhatsApp: sirve una sola vez.
        </p>
        <CopyLink link={state.data.link} />
      </div>
    );
  }
  const values = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field id="name" label="Nombre y apellido" required error={state?.fieldErrors?.name}>
        {(control) => (
          <Input {...control} name="name" autoComplete="off" defaultValue={values?.name ?? ""} />
        )}
      </Field>
      <Field id="email" label="Email" required error={state?.fieldErrors?.email}>
        {(control) => (
          <Input
            {...control}
            name="email"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={values?.email ?? ""}
          />
        )}
      </Field>
      <PhoneField state={state} />
      <RoleAndProfession state={state} defaultRole="asistente" specialties={specialties} />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Enviando…">Enviar invitación</SubmitButton>
      <FieldMessage className="text-center">
        Recibe un email para crear su contraseña. El enlace vence en 72 h.
      </FieldMessage>
    </form>
  );
}

export function CreateWithoutEmailForm({
  suggestedPassword,
  specialties,
}: {
  suggestedPassword: string;
  specialties: SpecialtyOption[];
}) {
  const [state, action] = useActionState<FormState, FormData>(createWithoutEmailAction, null);
  const values = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field id="name" label="Nombre y apellido" required error={state?.fieldErrors?.name}>
        {(control) => (
          <Input {...control} name="name" autoComplete="off" defaultValue={values?.name ?? ""} />
        )}
      </Field>
      <Field
        id="username"
        label="Usuario"
        required
        hint="Con esto entra. Letras minúsculas, números, punto o guion bajo; por ejemplo, juan.perez."
        error={state?.fieldErrors?.username}
      >
        {(control) => (
          <Input
            {...control}
            name="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            defaultValue={values?.username ?? ""}
          />
        )}
      </Field>
      <Field
        id="temporaryPassword"
        label="Contraseña provisoria"
        required
        hint="Dásela en persona. Al entrar por primera vez va a tener que elegir una propia."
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
      <PhoneField state={state} />
      <RoleAndProfession state={state} defaultRole="asistente" specialties={specialties} />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Creando…">Crear usuario</SubmitButton>
    </form>
  );
}
