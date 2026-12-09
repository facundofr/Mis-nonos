import { cn } from "@/lib/utils";

/** Bloque gris mientras carga (diseño EstadosUI). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("block animate-pulse rounded-md bg-muted", className)} />
  );
}

/** Lista de filas cargando. */
export function ListSkeleton({ rows = 5, label }: { rows?: number; label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 rounded-[14px] border bg-card p-4">
          <Skeleton className="size-11 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Aviso para lectores de pantalla mientras carga una pantalla o un bloque
 * (los esqueletos son decorativos).
 */
export function LoadingStatus({ label }: { label: string }) {
  return (
    <p role="status" className="sr-only">
      {label}
    </p>
  );
}

/** Tarjeta cargando: encabezado con título y descripción, y algunas filas. */
export function CardSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("rounded-[14px] border bg-card", className)}>
      <div className="flex flex-col gap-2 border-b px-5 py-4">
        <Skeleton className="h-5 w-2/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
      <div className="flex flex-col divide-y">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 px-5 py-3.5">
            <Skeleton className="size-9 shrink-0 rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Indicador (KPI) cargando, con la misma forma que la tarjeta de Inicio. */
export function KpiSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col gap-3 rounded-[14px] border bg-card p-4 sm:p-5"
    >
      <span className="flex items-center justify-between gap-2">
        <Skeleton className="h-3.5 w-1/2" />
        <Skeleton className="size-9 rounded-[10px]" />
      </span>
      <Skeleton className="h-7 w-10" />
      <Skeleton className="h-3.5 w-2/3" />
    </div>
  );
}
