import { ChevronDown } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Card, CardHeader } from "@/components/ui/card";
import { actionLabel } from "@/features/activity/labels";
import type { RecentActivityItem } from "@/features/activity/queries";
import { formatWhen } from "@/lib/time/format";

/**
 * Actividad reciente de toda la residencia (audit.read_all). Va plegada: no
 * pide acción y ocupaba dos pantallas del teléfono (auditoría, U1).
 */
export function RecentActivityCard({
  activity,
  now,
  timeZone,
}: {
  activity: RecentActivityItem[];
  now: Date;
  timeZone: string;
}) {
  return (
    <Card aria-labelledby="actividad" className="overflow-hidden">
      <CardHeader id="actividad" title="Actividad reciente" />
      {activity.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">Sin actividad todavía.</p>
      ) : (
        <details className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-[15px] font-medium text-primary-ink hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">
              Ver{" "}
              {activity.length === 1
                ? "el último cambio"
                : `los últimos ${activity.length} cambios`}
            </span>
            <span className="hidden group-open:inline">Ocultar</span>
            <ChevronDown
              aria-hidden="true"
              className="size-5 shrink-0 transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="divide-y border-t">
            {activity.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 px-5 py-3">
                <span className="text-[15px]">
                  <b className="font-semibold">{item.actorName ?? "Sistema"}</b> ·{" "}
                  {actionLabel(item.action).toLocaleLowerCase("es-AR")}
                  {item.residentId && item.residentName ? (
                    <>
                      {" · "}
                      {/* Subrayado siempre: dentro del texto, el color solo no alcanza. */}
                      <Link
                        href={`/pacientes/${item.residentId}` as Route}
                        className="text-primary-ink underline underline-offset-4"
                      >
                        {item.residentName}
                      </Link>
                    </>
                  ) : null}
                </span>
                <span className="text-[13px] text-muted-foreground">
                  {formatWhen(item.occurredAt, now, timeZone)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
