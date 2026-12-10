"use client";

import { Printer, RefreshCw } from "lucide-react";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import type { FormState } from "@/lib/forms";

import { rotateAttendanceTokenAction, setAttendanceQrModeAction } from "./actions";

/** Imprimir el QR. */
export function PrintButton() {
  return (
    <Button size="lg" onClick={() => window.print()}>
      <Printer aria-hidden="true" className="size-5" />
      Imprimir el QR
    </Button>
  );
}

const MODE_OPTIONS = [
  {
    value: "printed",
    label: "QR impreso",
    hint: "Un QR fijo pegado en la entrada (o en una pantalla). Es el de siempre.",
  },
  {
    value: "rotating",
    label: "QR en pantalla que cambia",
    hint: "Una tablet o pantalla en la entrada muestra un QR que cambia cada 30 segundos. Una foto del QR deja de servir al minuto.",
  },
] as const;

/** Cómo se ficha (docs/decisions/0030): QR impreso o QR en una pantalla que cambia. */
export function QrModeForm({ mode }: { mode: "printed" | "rotating" }) {
  const [state, action] = useActionState<FormState, FormData>(setAttendanceQrModeAction, null);
  return (
    <form action={action} className="flex flex-col gap-4 p-5">
      <FormMessage state={state} />
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Cómo se ficha</legend>
        {MODE_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex min-h-14 cursor-pointer items-start gap-3 rounded-[10px] border bg-card px-4 py-3 has-checked:border-[1.5px] has-checked:border-primary-ink has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/30"
          >
            <input
              type="radio"
              name="mode"
              value={option.value}
              defaultChecked={mode === option.value}
              className="mt-1 size-[18px] accent-primary-ink"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{option.label}</span>
              <span className="text-sm text-muted-foreground">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-[13px] leading-snug text-muted-foreground">
        Al pasar al QR que cambia, el código también cambia: el QR impreso deja de servir y hay que
        abrir el enlace nuevo en la pantalla de la entrada.
      </p>
      <SubmitButton size="md" className="self-start">
        Guardar
      </SubmitButton>
    </form>
  );
}

/** Cambiar el código, con confirmación: el QR impreso deja de funcionar. */
export function RotateTokenButton({ rotating = false }: { rotating?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(rotateAttendanceTokenAction, null);
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <div className="flex flex-col gap-3">
        <FormMessage state={state} />
        <Button
          variant="outline"
          size="md"
          className="self-start"
          onClick={() => setConfirming(true)}
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          Cambiar el código
        </Button>
      </div>
    );
  }
  return (
    <form
      action={(formData) => {
        setConfirming(false);
        action(formData);
      }}
      className="flex flex-col gap-3 rounded-[14px] border bg-card p-4"
    >
      <p className="text-sm">
        {rotating
          ? "La pantalla de la entrada deja de mostrar el QR: nadie puede registrar asistencia hasta que abras ahí el enlace nuevo."
          : "El QR impreso deja de funcionar: nadie puede registrar asistencia hasta que pegues el nuevo."}
      </p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton variant="destructive" size="md" pendingLabel="Cambiando…">
          Sí, cambiar el código
        </SubmitButton>
        <Button variant="ghost" size="md" onClick={() => setConfirming(false)}>
          Volver
        </Button>
      </div>
    </form>
  );
}
