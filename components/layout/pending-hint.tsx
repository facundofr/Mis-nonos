"use client";

import { useLinkStatus } from "next/link";

import { cn } from "@/lib/utils";

/**
 * Señal de que un enlace de la navegación está cargando (useLinkStatus):
 * con datos móviles lentos, al tocar se ve que la app respondió. Aparece
 * recién a los 150 ms, para que no parpadee si la página llega enseguida.
 * Siempre ocupa su lugar (no mueve nada) y es decorativa: el nombre del
 * enlace no cambia. Tiene que ir dentro de un <Link>.
 */
export function PendingHint({
  variant = "dot",
  className,
}: {
  /** "bar": raya arriba de la pestaña del teléfono; "dot": punto al costado. */
  variant?: "bar" | "dot";
  className?: string;
}) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none block transition-opacity",
        pending ? "opacity-100 delay-150 duration-200" : "opacity-0 delay-0 duration-0",
        variant === "bar" ? "absolute inset-x-5 top-0 h-[3px]" : "size-2 shrink-0",
        className,
      )}
    >
      <span
        className={cn("block size-full rounded-full bg-primary-ink", pending && "animate-pulse")}
      />
    </span>
  );
}
