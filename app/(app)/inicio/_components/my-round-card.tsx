import { NotebookPen } from "lucide-react";
import Link from "next/link";

import { ProgressBar } from "@/components/care/evolution-round";
import { buttonClassName } from "@/components/ui/button";
import { countRoundProgress } from "@/features/care/queries";
import { inTenant } from "@/lib/actions";

import type { HomeContext } from "./home-context";

/** La ronda del Profesional: cuántos lleva de cuántos, contado en la base. */
export async function MyRound({ home }: { home: HomeContext }) {
  const { context, site, specialty, weekStart, weekLabel } = home;
  if (!specialty) return null;
  const { done, total } = await inTenant(context, (tx) =>
    // Con pacientes asignados en el equipo tratante, solo esos (B1, 0035).
    countRoundProgress(tx, {
      siteId: site.id,
      specialtyId: specialty.id,
      weekStart,
      assignedTo: context.user.id,
    }),
  );
  return (
    <MyRoundCard specialtyName={specialty.name} done={done} total={total} weekLabel={weekLabel} />
  );
}

/** "Tu ronda de <especialidad>" del Profesional (docs/decisions/0026). */
export function MyRoundCard({
  specialtyName,
  done,
  total,
  weekLabel,
}: {
  specialtyName: string;
  done: number;
  total: number;
  weekLabel: string;
}) {
  return (
    <section
      aria-labelledby="ronda"
      className="flex flex-col gap-3 rounded-[14px] border bg-card p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id="ronda" className="flex items-center gap-2 text-base font-semibold">
            <NotebookPen aria-hidden="true" className="size-5 text-primary-ink" />
            Tu ronda de {specialtyName}
          </h2>
          <p className="text-sm text-muted-foreground">{weekLabel}</p>
        </div>
        <span className="text-[22px] leading-none font-semibold tabular-nums">
          {done}/{total}
        </span>
      </div>
      <ProgressBar value={done} max={total} />
      <p className="text-sm">
        {total === 0
          ? "No hay pacientes en la residencia."
          : done >= total
            ? "Ronda completa: evolucionaste a todos esta semana."
            : `Te ${total - done === 1 ? "falta 1 paciente" : `faltan ${total - done} pacientes`} esta semana.`}
      </p>
      <Link href="/evoluciones" className={buttonClassName({ size: "lg" })}>
        {done === 0 ? "Empezar la ronda" : "Seguir con la ronda"}
      </Link>
    </section>
  );
}
