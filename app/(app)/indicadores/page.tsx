import type { Metadata, Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import {
  formatDuration,
  formatHoursShort,
  monthKey,
  parseMonth,
  type Month,
} from "@/features/attendance/history";
import { monthlyIndicators } from "@/features/reports/indicators";
import { DISCHARGE_REASONS } from "@/features/residents/schemas";
import { getPermissions, requirePermission } from "@/lib/auth/authorization";
import { getDb } from "@/lib/db";
import { getSiteContext } from "@/lib/site/server";

import { MonthPicker } from "../fichaje/history-ui";
import { PageTip } from "../guia/page-tip";

export const metadata: Metadata = { title: "Indicadores" };

const plural = (value: number, one: string, many: string) =>
  `${value.toLocaleString("es-AR")} ${value === 1 ? one : many}`;

/**
 * Indicadores del mes para la dirección (B5 del roadmap,
 * docs/decisions/0031): evoluciones por especialidad, emergencias,
 * ingresos y egresos, y horas del personal. Solo números, sin datos de
 * pacientes. Solo Master y Administración (reports.read).
 */
export default async function IndicatorsPage({ searchParams }: PageProps<"/indicadores">) {
  const context = await requirePermission("reports.read");
  const [params, { site, today }, permissions] = await Promise.all([
    searchParams,
    getSiteContext(context),
    getPermissions(context),
  ]);
  const current: Month = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
  const asked = parseMonth(params.mes, current);
  const month = monthKey(asked) > monthKey(current) ? current : asked;

  const result = await monthlyIndicators(getDb(), context.tenant, permissions, {
    siteId: site.id,
    month,
  });
  if (!result.ok) throw new Error("No se pudieron calcular los indicadores.");
  const { evolutions, emergencies, admissions, discharges, staff } = result.indicators;
  const reasons = Object.entries(DISCHARGE_REASONS) as [keyof typeof DISCHARGE_REASONS, string][];
  const totalEvolutions = evolutions?.reduce((sum, row) => sum + row.evolutions, 0) ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Indicadores"
        description="Los números del mes de la residencia, para la dirección. Sin datos de pacientes."
        back={{ href: "/mas", label: "Más" }}
      />
      <PageTip context={context} tip="indicadores" />
      <MonthPicker month={month} basePath="/indicadores" current={current} />

      <section aria-label="Resumen del mes" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Ingresos" value={admissions.toLocaleString("es-AR")}>
          {plural(admissions, "paciente nuevo", "pacientes nuevos")}
        </StatTile>
        <StatTile label="Egresos" value={discharges.total.toLocaleString("es-AR")}>
          {discharges.total === 0
            ? "Ninguno este mes"
            : reasons
                .filter(([reason]) => discharges.byReason[reason] > 0)
                .map(([reason, label]) => `${discharges.byReason[reason]} ${shortReason(label)}`)
                .join(" · ")}
        </StatTile>
        {emergencies ? (
          <StatTile label="Emergencias" value={emergencies.total.toLocaleString("es-AR")}>
            {plural(emergencies.transferred, "con traslado", "con traslado")}
          </StatTile>
        ) : null}
        {staff ? (
          <StatTile label="Horas del personal" value={formatHoursShort(staff.ms)}>
            {plural(staff.people, "persona fichó", "personas ficharon")}
          </StatTile>
        ) : null}
      </section>

      {evolutions ? (
        <Card aria-labelledby="evoluciones">
          <CardHeader
            id="evoluciones"
            title="Evoluciones por especialidad"
            description="Evoluciones y atenciones vigentes del mes (sin las anuladas), y a cuántos pacientes distintos."
          />
          {evolutions.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">
              No hay especialidades activas.
            </p>
          ) : (
            <table className="w-full text-[15px]">
              <thead className="sr-only">
                <tr>
                  <th scope="col">Especialidad</th>
                  <th scope="col">Evoluciones</th>
                  <th scope="col">Pacientes</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {evolutions.map((row) => (
                  <tr key={row.specialtyId}>
                    <th scope="row" className="px-5 py-3 text-left font-medium">
                      {row.name}
                    </th>
                    <td className="px-2 py-3 text-right font-semibold tabular-nums">
                      {plural(row.evolutions, "evolución", "evoluciones")}
                    </td>
                    <td className="px-5 py-3 text-right text-sm text-muted-foreground tabular-nums">
                      {plural(row.residents, "paciente", "pacientes")}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t">
                <tr>
                  <th scope="row" className="px-5 py-3 text-left font-semibold">
                    Total
                  </th>
                  <td className="px-2 py-3 text-right font-semibold tabular-nums">
                    {plural(totalEvolutions, "evolución", "evoluciones")}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          )}
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card aria-labelledby="egresos">
          <CardHeader
            id="egresos"
            title="Ingresos y egresos"
            description="Por la fecha de ingreso y la de egreso cargadas en cada paciente."
          />
          <dl className="divide-y text-[15px]">
            <Row label="Ingresos">{admissions.toLocaleString("es-AR")}</Row>
            {reasons.map(([reason, label]) => (
              <Row key={reason} label={`Egresos · ${label}`}>
                {discharges.byReason[reason].toLocaleString("es-AR")}
              </Row>
            ))}
          </dl>
        </Card>

        {staff ? (
          <Card aria-labelledby="personal">
            <CardHeader
              id="personal"
              title="Horas del personal"
              description="Como en el historial de fichaje: cuentan las estadías con entrada y salida, o en curso."
              action={
                <Link
                  href={`/fichaje/historial?mes=${monthKey(month)}` as Route}
                  className="text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
                >
                  Ver el historial
                </Link>
              }
            />
            <dl className="divide-y text-[15px]">
              <Row label="Horas trabajadas">{formatDuration(staff.ms)}</Row>
              <Row label="Personas que ficharon">{staff.people.toLocaleString("es-AR")}</Row>
              <Row label="Estadías completas o en curso">
                {staff.sessions.toLocaleString("es-AR")}
              </Row>
              <Row label="Estadías sin cerrar">{staff.gaps.toLocaleString("es-AR")}</Row>
            </dl>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

/** "Traslado a otra institución" → "traslado". */
function shortReason(label: string): string {
  return (label.split(" ")[0] ?? label).toLocaleLowerCase("es-AR");
}

/** Un número del mes, grande, con su etiqueta y una aclaración. */
function StatTile({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border bg-card p-4">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <span className="text-3xl font-semibold tracking-tight">{value}</span>
      <span className="text-[13px] leading-snug text-muted-foreground">{children}</span>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3">
      <dt>{label}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}
