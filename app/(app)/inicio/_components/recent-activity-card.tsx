import type { Route } from "next";
import Link from "next/link";

import { Card, CardHeader } from "@/components/ui/card";
import { actionLabel } from "@/features/activity/labels";
import type { RecentActivityItem } from "@/features/activity/queries";
import { formatWhen } from "@/lib/time/format";

/** Actividad reciente de toda la residencia (audit.read_all). */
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
    <Card aria-labelledby="actividad">
      <CardHeader id="actividad" title="Actividad reciente" />
      {activity.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">Sin actividad todavía.</p>
      ) : (
        <ul className="divide-y">
          {activity.map((item) => (
            <li key={item.id} className="flex flex-col gap-0.5 px-5 py-3">
              <span className="text-[15px]">
                <b className="font-semibold">{item.actorName ?? "Sistema"}</b> ·{" "}
                {actionLabel(item.action).toLocaleLowerCase("es-AR")}
                {item.residentId && item.residentName ? (
                  <>
                    {" · "}
                    <Link
                      href={`/pacientes/${item.residentId}` as Route}
                      className="text-primary-ink underline-offset-4 hover:underline"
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
      )}
    </Card>
  );
}
