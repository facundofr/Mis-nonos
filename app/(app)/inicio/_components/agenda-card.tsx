import { CalendarDays } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Card, CardHeader } from "@/components/ui/card";
import type { ControlRow } from "@/features/care/queries";
import { EVOLUTION_REASON } from "@/features/care/schemas";
import { fullName } from "@/features/residents/format";
import { isSectionHidden } from "@/lib/navigation/hidden";

import { MONTHS } from "./format";

/** Agenda de la residencia: controles de los próximos 30 días (los vencidos, marcados). */
export function AgendaCard({ agenda, today }: { agenda: ControlRow[]; today: string }) {
  return (
    <Card aria-labelledby="agenda">
      <CardHeader
        id="agenda"
        title="Agenda de la residencia"
        description="Controles de los próximos 30 días."
      />
      {agenda.length === 0 ? (
        <div className="flex flex-col gap-2 px-5 py-4 text-sm text-muted-foreground">
          <p className="flex items-center gap-2">
            <CalendarDays aria-hidden="true" className="size-4" />
            No hay nada agendado para los próximos 30 días.
          </p>
          {isSectionHidden("especialidades") ? null : (
            <Link
              href="/especialidades"
              className="font-medium text-primary-ink underline-offset-4 hover:underline"
            >
              Gestionar en Especialidades
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y">
          {agenda.slice(0, 6).map((item) => {
            const [, month, day] = item.nextControlOn.split("-").map(Number);
            const overdue = item.nextControlOn < today;
            return (
              <li key={item.encounterId}>
                <Link
                  href={`/pacientes/${item.residentId}?tab=evoluciones` as Route}
                  className="flex items-center gap-3 px-5 py-3 hover:bg-muted/60"
                >
                  <span
                    className={
                      overdue
                        ? "flex size-11 shrink-0 flex-col items-center justify-center rounded-[10px] bg-warning text-warning-foreground"
                        : "flex size-11 shrink-0 flex-col items-center justify-center rounded-[10px] bg-secondary text-secondary-foreground"
                    }
                  >
                    <span className="text-[15px] leading-none font-semibold tabular-nums">
                      {day}
                    </span>
                    <span className="text-[10px] font-medium uppercase">
                      {MONTHS[(month ?? 1) - 1]}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-medium">
                      {fullName({
                        firstName: item.residentFirstName,
                        lastName: item.residentLastName,
                      })}
                    </span>
                    <span className="truncate text-[13px] text-muted-foreground">
                      {overdue ? "Vencido · " : ""}
                      {item.specialtyName} ·{" "}
                      {item.reason === EVOLUTION_REASON ? "control" : item.reason}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
