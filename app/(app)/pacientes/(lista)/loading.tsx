import { ListSkeleton, LoadingStatus, Skeleton } from "@/components/ui/skeleton";

/*
 * Mientras carga la lista de pacientes (auditoría, F1). Está en el grupo
 * (lista) para que no se muestre al abrir la ficha o la emergencia de un
 * paciente, que tienen su propia espera.
 */
export default function ResidentsLoading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <LoadingStatus label="Cargando pacientes…" />
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Pacientes</h1>
        <Skeleton className="h-4 w-20" />
      </div>
      <Skeleton className="h-12 w-full rounded-[10px]" />
      <div aria-hidden="true" className="flex gap-2">
        <Skeleton className="h-10 w-24 rounded-full" />
        <Skeleton className="h-10 w-36 rounded-full" />
        <Skeleton className="h-10 w-28 rounded-full" />
      </div>
      <ListSkeleton rows={6} label="Cargando pacientes" />
    </div>
  );
}
