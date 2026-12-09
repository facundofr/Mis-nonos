import { Siren } from "lucide-react";
import Link from "next/link";

/** Acceso a la ficha de emergencia: buscar al paciente y abrir su ficha. */
export function EmergencyCard() {
  return (
    <section
      aria-labelledby="emergencia"
      className="flex flex-col gap-3 rounded-[14px] border border-danger-border bg-danger-surface p-5 text-danger-surface-foreground"
    >
      <h2 id="emergencia" className="flex items-center gap-2 text-base font-semibold">
        <Siren aria-hidden="true" className="size-5" />
        Emergencia
      </h2>
      <p className="text-sm leading-relaxed">
        Buscá al paciente y abrí su ficha: contactos, alergias, cobertura y hoja de derivación.
      </p>
      <Link
        href="/pacientes"
        className="flex h-11 items-center justify-center rounded-lg bg-destructive text-[15px] font-semibold text-destructive-foreground"
      >
        Abrir ficha de emergencia
      </Link>
    </section>
  );
}
