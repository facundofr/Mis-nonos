import { CardSkeleton, KpiSkeleton, LoadingStatus, Skeleton } from "@/components/ui/skeleton";

/*
 * Mientras carga Inicio (auditoría, F1): se ve al instante con la forma de
 * la pantalla, para que con datos móviles lentos nadie toque dos veces ni
 * crea que se colgó.
 */
export default function HomeLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <LoadingStatus label="Cargando el inicio…" />
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-8 w-3/5 max-w-72" />
        <Skeleton className="h-4 w-2/5 max-w-56" />
      </div>
      <CardSkeleton rows={2} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KpiSkeleton />
        <KpiSkeleton />
      </div>
      <CardSkeleton rows={3} />
    </div>
  );
}
