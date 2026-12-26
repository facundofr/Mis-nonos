import { ChevronRight, CircleCheck } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import type { RoundRow, WeekRow } from "@/features/care/queries";
import { fullName } from "@/features/residents/format";
import { formatDate } from "@/lib/time/format";
import { localDateKey, toLocal } from "@/lib/time/zoned";
import { cn } from "@/lib/utils";

/*
 * Ronda de evoluciones de la semana (docs/decisions/0026): la lista de
 * pacientes y el resumen por profesional (0039).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Días de calendario (en la hora de la sede) entre dos instantes. */
function calendarDays(from: Date, to: Date, timeZone: string): number {
  const day = (instant: Date) => Date.parse(localDateKey(toLocal(instant, timeZone)));
  return Math.round((day(to) - day(from)) / DAY_MS);
}

/** "hoy", "ayer" o "hace 7 días (30/11)". */
export function sinceText(lastAt: Date, now: Date, timeZone: string): string {
  const days = calendarDays(lastAt, now, timeZone);
  if (days <= 0) return "hoy";
  if (days === 1) return "ayer";
  return `hace ${days} días (${formatDate(lastAt, timeZone).slice(0, 5)})`;
}

/** Barra de avance; el número va siempre en texto al lado. */
export function ProgressBar({ value, max }: { value: number; max: number }) {
  const percent = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <span aria-hidden="true" className="block h-2 w-full overflow-hidden rounded-full bg-muted">
      <span
        className={cn(
          "block h-full rounded-full",
          percent >= 100 ? "bg-success-foreground" : "bg-primary",
        )}
        style={{ width: `${Math.min(percent, 100)}%` }}
      />
    </span>
  );
}

export function RoundList({
  rows,
  hrefFor,
  now,
  timeZone,
  currentUserId,
}: {
  rows: RoundRow[];
  hrefFor: (residentId: string) => Route;
  now: Date;
  timeZone: string;
  /** Para mostrar "por vos" en lugar del propio nombre. */
  currentUserId?: string;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => {
        const name = fullName(row);
        const author =
          currentUserId && row.lastAuthorId === currentUserId ? "vos" : row.lastAuthorName;
        const last = row.lastAt
          ? `Última: ${sinceText(row.lastAt, now, timeZone)}${author ? `, por ${author}` : ""}`
          : "Sin evoluciones todavía";
        return (
          <li key={row.residentId}>
            <Link
              href={hrefFor(row.residentId)}
              className="flex items-center gap-3 rounded-[14px] border bg-card p-3.5 hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
            >
              <Avatar name={name} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-semibold">{name}</span>
                <span className="text-sm text-muted-foreground">
                  {row.roomLabel ? `Hab. ${row.roomLabel} · ` : ""}
                  {last}
                </span>
              </span>
              {row.doneThisWeek ? (
                <CircleCheck
                  aria-label="Evolucionado esta semana"
                  className="size-5 shrink-0 text-success-foreground"
                />
              ) : (
                <ChevronRight
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted-foreground"
                />
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Resumen de la semana por profesional (Administración): "Kinesiología 18/18 · Pablo Díaz". */
export function WeekSummaryList({
  rows,
  residents,
  now,
  timeZone,
}: {
  rows: WeekRow[];
  residents: number;
  now: Date;
  timeZone: string;
}) {
  return (
    <ul className="divide-y">
      {rows.map((row) => (
        <li key={`${row.specialtyId}:${row.professionalId ?? ""}`}>
          <Link
            href={
              `/evoluciones?especialidad=${row.specialtyId}${
                row.professionalId ? `&profesional=${row.professionalId}` : ""
              }` as Route
            }
            className="flex flex-col gap-1.5 px-5 py-3.5 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
          >
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{row.name}</span>
              <span className="text-[15px] font-semibold tabular-nums">
                {row.done}/{residents}
              </span>
            </span>
            <ProgressBar value={row.done} max={residents} />
            <span className="text-sm text-muted-foreground">
              {row.professionalName ?? "Sin profesionales con cuenta"}
              {" · "}
              {row.lastAt
                ? `Última evolución: ${sinceText(row.lastAt, now, timeZone)}`
                : "Sin evoluciones todavía"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
