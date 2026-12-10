import { NotebookPen } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { EvolutionTimeline } from "@/components/care/evolution-timeline";
import { MonthlyPdfForm } from "@/components/care/monthly-pdf-form";
import { buttonClassName } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import type { EncounterRow } from "@/features/care/queries";
import { cn } from "@/lib/utils";

import { EVOLUTIONS_MAX } from "./tabs";

/**
 * Pestaña "Evoluciones" (docs/decisions/0026): todas las especialidades, con
 * filtro por especialidad y "Ver más".
 */
export function EvolutionsTab({
  residentId,
  evolutions,
  specialties,
  specialtyId,
  limit,
  canEvolve,
  timeZone,
  pdfMonthToday,
}: {
  residentId: string;
  evolutions: EncounterRow[];
  /** Especialidades con atenciones del paciente (para el filtro). */
  specialties: { id: string; name: string }[];
  /** Especialidad elegida en el filtro, si hay una. */
  specialtyId: string | null;
  limit: number;
  /** Quien tiene especialidad, con el paciente en la residencia o internado fuera. */
  canEvolve: boolean;
  timeZone: string;
  /**
   * Fecha de hoy en la sede, solo con care.export: muestra la descarga del PDF
   * del mes (D12). Sin el permiso llega null y no se muestra.
   */
  pdfMonthToday: string | null;
}) {
  const id = residentId;
  return (
    <Card>
      <CardHeader
        title="Evoluciones"
        description="De todas las especialidades, de la más nueva a la más vieja."
        action={
          canEvolve ? (
            <Link href={`/evoluciones/${id}` as Route} className={buttonClassName({ size: "md" })}>
              <NotebookPen aria-hidden="true" className="size-4" />
              Evolucionar
            </Link>
          ) : undefined
        }
      />
      {pdfMonthToday !== null ? <MonthlyPdfForm residentId={id} today={pdfMonthToday} /> : null}
      {specialties.length > 1 ? (
        <nav
          aria-label="Filtrar por especialidad"
          className="flex gap-2 overflow-x-auto border-b px-5 py-3"
        >
          {[{ id: "", name: "Todas" }, ...specialties].map((item) => {
            const current = specialtyId !== null ? specialtyId === item.id : item.id === "";
            return (
              <Link
                key={item.id || "todas"}
                href={
                  (item.id
                    ? `/pacientes/${id}?tab=evoluciones&especialidad=${item.id}`
                    : `/pacientes/${id}?tab=evoluciones`) as Route
                }
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium",
                  current
                    ? "border-primary-ink bg-secondary text-secondary-foreground"
                    : "bg-card text-muted-foreground",
                )}
              >
                {item.name}
              </Link>
            );
          })}
        </nav>
      ) : null}
      <EvolutionTimeline
        encounters={evolutions}
        timeZone={timeZone}
        emptyText={
          specialtyId !== null
            ? "No hay evoluciones de esta especialidad."
            : "Cuando un profesional lo evolucione, va a aparecer acá."
        }
      />
      {evolutions.length === limit && limit < EVOLUTIONS_MAX ? (
        <div className="border-t px-5 py-3">
          <Link
            href={
              `/pacientes/${id}?tab=evoluciones${
                specialtyId !== null ? `&especialidad=${specialtyId}` : ""
              }&mas=1` as Route
            }
            className="text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
          >
            Ver más
          </Link>
        </div>
      ) : null}
    </Card>
  );
}
