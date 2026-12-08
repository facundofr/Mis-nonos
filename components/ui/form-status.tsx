"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

import type { FormState } from "@/lib/forms";

import { Button } from "./button";
import { Notice } from "./notice";

/** Botón de envío que se deshabilita y cambia el texto mientras se guarda. */
export function SubmitButton({
  children,
  pendingLabel = "Guardando…",
  disabled,
  ...props
}: Omit<ComponentProps<typeof Button>, "type"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  // `disabled` va después del resto: si quien lo usa pasa disabled={false},
  // el botón igual se bloquea mientras se guarda (F2 de la auditoría).
  return (
    <Button type="submit" {...props} disabled={pending || disabled}>
      {pending ? pendingLabel : children}
    </Button>
  );
}

/** Resultado general de un formulario: error o éxito, anunciado por lectores de pantalla. */
export function FormMessage({ state }: { state: FormState<unknown> }) {
  if (state?.error) return <Notice tone="error">{state.error}</Notice>;
  if (state?.success) return <Notice tone="success">{state.success}</Notice>;
  return null;
}
