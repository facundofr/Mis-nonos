import { formatLongDate } from "@/lib/time/format";
import { shiftLabel, type ShiftOccurrence } from "@/lib/time/shifts";
import { toLocal } from "@/lib/time/zoned";

import { greeting } from "./format";

/** Saludo de Inicio con el turno en curso y la fecha de la sede. */
export function HomeHeader({
  firstName,
  now,
  timeZone,
  current,
}: {
  firstName: string;
  now: Date;
  timeZone: string;
  current: ShiftOccurrence | null;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="text-[26px] leading-tight font-semibold tracking-tight">
          {greeting(toLocal(now, timeZone).hour)}, {firstName}
        </h1>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          {current ? (
            <span className="font-medium text-primary-ink">
              Turno {shiftLabel(current.shift).toLocaleLowerCase("es-AR")}
            </span>
          ) : null}
          {current ? <span aria-hidden="true">·</span> : null}
          <span className="first-letter:uppercase">{formatLongDate(now, timeZone)}</span>
        </p>
      </div>
    </div>
  );
}
