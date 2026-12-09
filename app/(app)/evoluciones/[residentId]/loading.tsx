import { LoadingStatus, Skeleton } from "@/components/ui/skeleton";

/*
 * Mientras abre "Evolucionar" desde la ronda o desde la ficha (auditoría,
 * F1): el paciente arriba y el campo de la evolución.
 */
export default function EvolveLoading() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5" aria-busy="true">
      <LoadingStatus label="Abriendo la evolución…" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-7 w-1/2 max-w-56" />
      </div>
      <div aria-hidden="true" className="flex flex-col gap-3 rounded-[14px] border bg-card p-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-1/4" />
          </div>
        </div>
        <Skeleton className="h-11 w-full rounded-lg" />
      </div>
      <div aria-hidden="true" className="flex flex-col gap-2">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-40 w-full rounded-[10px]" />
      </div>
      <Skeleton className="h-12 w-full rounded-[10px]" />
    </div>
  );
}
