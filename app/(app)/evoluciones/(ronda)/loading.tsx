import { ListSkeleton, LoadingStatus, Skeleton } from "@/components/ui/skeleton";

/*
 * Mientras carga la ronda de evoluciones o el resumen de la semana
 * (auditoría, F1). Está en el grupo (ronda): "Evolucionar" tiene la suya.
 */
export default function EvolutionsLoading() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5" aria-busy="true">
      <LoadingStatus label="Cargando las evoluciones…" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-1/2 max-w-64" />
        <Skeleton className="h-4 w-1/3 max-w-48" />
      </div>
      <div aria-hidden="true" className="flex flex-col gap-3 rounded-[14px] border bg-card p-4">
        <span className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="h-4 w-14" />
        </span>
        <Skeleton className="h-2 w-full rounded-full" />
      </div>
      <Skeleton className="h-5 w-2/5" />
      <ListSkeleton rows={5} label="Cargando la ronda" />
    </div>
  );
}
