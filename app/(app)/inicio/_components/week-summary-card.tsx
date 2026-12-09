import type { Route } from "next";
import Link from "next/link";

import { WeekSummaryList } from "@/components/care/evolution-round";
import { Card, CardHeader } from "@/components/ui/card";
import { weekSummaryBySpecialty, type SpecialtyWeekRow } from "@/features/care/queries";
import { inTenant } from "@/lib/actions";

import type { HomeContext } from "./home-context";

/** Evoluciones de la semana por especialidad (Administración y Master, sin especialidad). */
export async function WeekSummary({ home }: { home: HomeContext }) {
  const { context, permissions, site, weekStart, weekLabel, now } = home;
  const summary = await inTenant(context, (tx) =>
    weekSummaryBySpecialty(tx, { siteId: site.id, weekStart }),
  );
  return (
    <WeekSummaryCard
      summary={summary}
      weekLabel={weekLabel}
      canManageUsers={permissions.has("users.manage")}
      now={now}
      timeZone={site.timezone}
    />
  );
}

/** "Evoluciones de la semana" de Administración: una fila por especialidad (0026). */
export function WeekSummaryCard({
  summary,
  weekLabel,
  canManageUsers,
  now,
  timeZone,
}: {
  summary: { residents: number; rows: SpecialtyWeekRow[] };
  weekLabel: string;
  canManageUsers: boolean;
  now: Date;
  timeZone: string;
}) {
  return (
    <Card aria-labelledby="evoluciones-semana">
      <CardHeader
        id="evoluciones-semana"
        title="Evoluciones de la semana"
        description={`${weekLabel} · ${summary.residents} ${summary.residents === 1 ? "paciente" : "pacientes"} en la residencia.`}
      />
      {summary.rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">
          Todavía no hay profesionales con especialidad.{" "}
          {canManageUsers ? (
            <Link
              href="/usuarios"
              className="font-medium text-primary-ink underline-offset-4 hover:underline"
            >
              Elegila en su usuario
            </Link>
          ) : null}
        </p>
      ) : (
        <WeekSummaryList
          rows={summary.rows}
          residents={summary.residents}
          now={now}
          timeZone={timeZone}
          hrefFor={(specialtyId) => `/evoluciones?especialidad=${specialtyId}` as Route}
        />
      )}
    </Card>
  );
}
