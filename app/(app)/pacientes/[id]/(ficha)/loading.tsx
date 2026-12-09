import Link from "next/link";

import { CardSkeleton, LoadingStatus, Skeleton } from "@/components/ui/skeleton";

/*
 * Mientras carga la ficha del paciente (auditoría, F1): la forma del
 * encabezado, las pestañas y la primera tarjeta. Está en el grupo (ficha):
 * editar, contactos, legajo y la emergencia no la heredan.
 */
export default function ResidentLoading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <LoadingStatus label="Abriendo la ficha del paciente…" />
      <Link
        href="/pacientes"
        className="w-fit text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
      >
        ‹ Pacientes
      </Link>
      <div aria-hidden="true" className="flex flex-col gap-3 rounded-[14px] border bg-card p-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-14 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-6 w-3/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        </div>
        <Skeleton className="h-11 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
      </div>
      <div aria-hidden="true" className="flex gap-6 border-b px-3 pt-2 pb-3.5">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-14" />
      </div>
      <CardSkeleton rows={4} />
    </div>
  );
}
