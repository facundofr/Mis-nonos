import { Activity, BellRing } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { VitalsChart } from "@/components/vitals/vitals-chart";
import { listResidentAlerts, type CareAlertRow } from "@/features/alerts/queries";
import { ALERT_RULE_LABELS, describeAlert } from "@/features/alerts/rules";
import { fullName } from "@/features/residents/format";
import { getResident } from "@/features/residents/queries";
import { listVitalSigns, type VitalSignRow } from "@/features/vitals/queries";
import {
  formatPressure,
  formatVital,
  outOfRange,
  VITALS,
  type VitalKey,
} from "@/features/vitals/ranges";
import { inTenant } from "@/lib/actions";
import { getPermissions, requirePermission } from "@/lib/auth/authorization";
import { getSiteContext } from "@/lib/site/server";
import { formatDateTime } from "@/lib/time/format";

import { ResolveAlertForm, VoidVitalSignForm } from "./vitals-forms";
import { PageTip } from "../../../guia/page-tip";

export const metadata: Metadata = { title: "Controles" };

/** Cuántos controles trae el historial (los gráficos usan los vigentes de estos). */
const HISTORY_LIMIT = 100;

const CHARTS: { id: string; title: string; keys: VitalKey[] }[] = [
  { id: "peso", title: "Peso", keys: ["weightKg"] },
  { id: "presion", title: "Presión arterial", keys: ["systolic", "diastolic"] },
  { id: "pulso", title: "Frecuencia cardíaca", keys: ["heartRate"] },
  { id: "temperatura", title: "Temperatura", keys: ["temperatureC"] },
  { id: "saturacion", title: "Saturación de oxígeno", keys: ["spo2"] },
  { id: "glucemia", title: "Glucemia", keys: ["glucoseMgDl"] },
];

/** "68,5 kg · 120/80 mmHg · 36,8 °C" con lo que tiene la toma. */
function summary(row: VitalSignRow): string {
  const parts: string[] = [];
  if (row.weightKg !== null) parts.push(formatVital("weightKg", row.weightKg));
  const pressure = formatPressure(row);
  if (pressure) parts.push(pressure);
  for (const key of ["heartRate", "temperatureC", "spo2", "glucoseMgDl"] as const) {
    const value = row[key];
    if (value !== null) parts.push(`${VITALS[key].short} ${formatVital(key, value)}`);
  }
  return parts.join(" · ");
}

/** Alertas por reglas del paciente: las abiertas primero, con el botón para revisarlas. */
function AlertsCard({ alerts, timeZone }: { alerts: CareAlertRow[]; timeZone: string }) {
  const open = alerts.filter((alert) => !alert.resolvedAt).length;
  return (
    <Card aria-labelledby="alertas-titulo" id="alertas" className="scroll-mt-20">
      <CardHeader
        id="alertas-titulo"
        title="Alertas"
        description={
          open > 0
            ? `${open === 1 ? "Una alerta abierta" : `${open} alertas abiertas`}: revisalas y marcalas.`
            : "Sin alertas abiertas. Las revisadas quedan acá."
        }
      />
      <ul className="divide-y">
        {alerts.map((alert) => (
          <li key={alert.id} className="flex flex-col gap-1.5 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <BellRing aria-hidden className="size-4 text-muted-foreground" />
              <span className="text-sm font-medium">{ALERT_RULE_LABELS[alert.rule]}</span>
              {alert.resolvedAt ? (
                <Badge tone="neutral">Revisada</Badge>
              ) : (
                <Badge tone="danger">Abierta</Badge>
              )}
            </div>
            <p className="text-[15px]">{describeAlert(alert.rule, alert.detail)}</p>
            <p className="text-[13px] text-muted-foreground">
              {formatDateTime(alert.createdAt, timeZone)}
            </p>
            {alert.resolvedAt ? (
              <p className="text-[13px] text-muted-foreground">
                Revisada por {alert.resolvedByName ?? "otra persona"} el{" "}
                {formatDateTime(alert.resolvedAt, timeZone)}
                {alert.resolutionNote ? `: ${alert.resolutionNote}` : "."}
              </p>
            ) : (
              <details className="rounded-lg border">
                <summary className="flex h-10 cursor-pointer items-center px-3 text-sm font-medium">
                  Marcar como revisada
                </summary>
                <div className="p-3 pt-0">
                  <ResolveAlertForm alertId={alert.id} />
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * Controles de un paciente (B2, docs/decisions/0033): un gráfico por medida
 * con los controles vigentes y el historial completo, con los anulados
 * tachados y su motivo. No se editan: se anulan.
 */
export default async function VitalsPage({
  params,
  searchParams,
}: PageProps<"/pacientes/[id]/controles">) {
  const context = await requirePermission("vitals.read");
  const { id } = await params;
  const query = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const [{ site }, permissions] = await Promise.all([
    getSiteContext(context),
    getPermissions(context),
  ]);
  // Las alertas las ven y las revisan quienes las reciben (A4, 0034).
  const canSeeAlerts = permissions.has("care.manage");
  const data = await inTenant(context, async (tx) => {
    const resident = await getResident(tx, id);
    if (
      !resident ||
      resident.status === "admission_draft" ||
      resident.status === "admission_cancelled"
    ) {
      return null;
    }
    return {
      resident,
      vitals: await listVitalSigns(tx, { residentId: id, limit: HISTORY_LIMIT }),
      alerts: canSeeAlerts ? await listResidentAlerts(tx, { residentId: id }) : [],
    };
  });
  if (!data) notFound();
  const { resident, vitals, alerts } = data;
  const name = fullName(resident);
  const valid = vitals.filter((row) => !row.voidedAt);
  const canRecord = permissions.has("vitals.record");
  const canVoidAny = permissions.has("care.manage");
  const charts = CHARTS.map((chart) => ({
    ...chart,
    series: chart.keys.map((key) => ({
      key,
      points: valid
        .filter((row) => row[key] !== null)
        .map((row) => ({ at: row.measuredAt, value: row[key]! })),
    })),
  })).filter((chart) => chart.series.some((item) => item.points.length > 0));

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title={`Controles · ${name}`}
        description="Signos vitales: un gráfico por medida y el historial."
        back={{ href: `/pacientes/${id}?tab=controles` as Route, label: name }}
        actions={
          canRecord && ["active", "hospitalized"].includes(resident.status) ? (
            <Link
              href={`/pacientes/${id}?tab=controles` as Route}
              className={buttonClassName({ size: "md" })}
            >
              Cargar un control
            </Link>
          ) : undefined
        }
      />
      <PageTip context={context} tip="controles" />
      {query.anulado ? (
        <Notice tone="success">Control anulado. Si hacía falta, cargalo de nuevo.</Notice>
      ) : null}

      {query.revisada ? <Notice tone="success">Alerta marcada como revisada.</Notice> : null}

      {alerts.length > 0 ? <AlertsCard alerts={alerts} timeZone={site.timezone} /> : null}

      {vitals.length === 0 ? (
        <Card>
          <EmptyState icon={Activity} title="Todavía no hay controles">
            Cuando se cargue el primero desde la ficha, aparece acá con su gráfico.
          </EmptyState>
        </Card>
      ) : null}

      {charts.map((chart) => (
        <Card key={chart.id} aria-labelledby={`grafico-${chart.id}`}>
          <CardHeader id={`grafico-${chart.id}`} title={chart.title} />
          <div className="p-4 sm:p-5">
            <VitalsChart
              id={`grafico-${chart.id}-svg`}
              title={`${chart.title} de ${name}`}
              series={chart.series}
              rangeKey={chart.keys.length === 1 ? chart.keys[0]! : null}
              timeZone={site.timezone}
            />
          </div>
        </Card>
      ))}

      {vitals.length > 0 ? (
        <Card aria-labelledby="historial">
          <CardHeader
            id="historial"
            title="Historial"
            description={`Del más nuevo al más viejo${vitals.length === HISTORY_LIMIT ? ` (los últimos ${HISTORY_LIMIT})` : ""}.`}
          />
          <ul className="divide-y">
            {vitals.map((row) => {
              const outs = row.voidedAt ? [] : outOfRange(row);
              const canVoid =
                canRecord && !row.voidedAt && (row.createdBy === context.user.id || canVoidAny);
              return (
                <li key={row.id} className="flex flex-col gap-1.5 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium tabular-nums">
                      {formatDateTime(row.measuredAt, site.timezone)}
                    </span>
                    {row.voidedAt ? <Badge tone="neutral">Anulado</Badge> : null}
                    {outs.length > 0 ? <Badge tone="danger">Fuera de rango</Badge> : null}
                  </div>
                  <p className={row.voidedAt ? "text-[15px] line-through" : "text-[15px]"}>
                    {summary(row)}
                  </p>
                  {row.notes ? <p className="text-sm text-muted-foreground">{row.notes}</p> : null}
                  <p className="text-[13px] text-muted-foreground">Cargó {row.authorName}</p>
                  {row.voidedAt ? (
                    <p className="text-[13px] text-muted-foreground">
                      Anulado por {row.voidedByName ?? "otra persona"} el{" "}
                      {formatDateTime(row.voidedAt, site.timezone)}: {row.voidReason}
                    </p>
                  ) : null}
                  {canVoid ? (
                    <details className="rounded-lg border">
                      <summary className="flex h-10 cursor-pointer items-center px-3 text-sm font-medium">
                        ¿Hay un error? Anular el control
                      </summary>
                      <div className="p-3 pt-0">
                        <VoidVitalSignForm vitalSignId={row.id} />
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
