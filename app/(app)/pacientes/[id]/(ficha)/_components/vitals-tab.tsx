import { Activity, ChartLine } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import {
  checkRange,
  describeOutOfRange,
  formatVital,
  VITAL_KEYS,
  VITALS,
  type LatestValue,
  type OutOfRange,
  type VitalKey,
} from "@/features/vitals/ranges";
import { formatWhen } from "@/lib/time/format";

import { VitalSignForm } from "../../controles/vitals-forms";

/**
 * Pestaña "Controles" (B2, docs/decisions/0033): los últimos valores de cada
 * medida, el formulario para cargar uno y el enlace al historial con los
 * gráficos.
 */
export function VitalsTab({
  residentId,
  latest,
  saved,
  canRecord,
  defaults,
  now,
  timeZone,
}: {
  residentId: string;
  latest: Partial<Record<VitalKey, LatestValue>>;
  /** El control recién guardado: qué quedó fuera de rango (o nada). */
  saved: OutOfRange[] | null;
  canRecord: boolean;
  defaults: { date: string; time: string };
  now: Date;
  timeZone: string;
}) {
  const keys = VITAL_KEYS.filter((key) => key !== "diastolic" && latest[key]);
  return (
    <div className="flex flex-col gap-4">
      {saved ? (
        saved.length > 0 ? (
          <Notice tone="warning">
            <p className="font-semibold">Control guardado, con valores fuera de lo esperable:</p>
            <ul className="list-disc pl-5">
              {saved.map((item) => (
                <li key={item.key}>{describeOutOfRange(item)}</li>
              ))}
            </ul>
            <p>Se avisa a Master y a Administración.</p>
          </Notice>
        ) : (
          <Notice tone="success">Control guardado.</Notice>
        )
      ) : null}

      <Card>
        <CardHeader
          title="Últimos valores"
          description="El último control vigente de cada medida."
          action={
            <Link
              href={`/pacientes/${residentId}/controles` as Route}
              className={buttonClassName({ variant: "outline", size: "md" })}
            >
              <ChartLine aria-hidden="true" className="size-4" />
              Historial y gráficos
            </Link>
          }
        />
        {keys.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-4 text-sm text-muted-foreground">
            <Activity aria-hidden="true" className="size-4" />
            Todavía no tiene controles cargados.
          </p>
        ) : (
          <dl className="grid divide-y sm:grid-cols-2 sm:divide-y-0">
            {keys.map((key) => {
              const item = latest[key]!;
              const pressure = key === "systolic" ? latest.diastolic : undefined;
              const outs = [
                checkRange(key, item.value),
                pressure ? checkRange("diastolic", pressure.value) : null,
              ].filter(Boolean);
              return (
                <div key={key} className="flex flex-col gap-0.5 px-5 py-3 sm:border-b">
                  <dt className="text-sm text-muted-foreground">
                    {key === "systolic" ? "Presión arterial" : VITALS[key].label}
                  </dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-semibold tabular-nums">
                      {pressure
                        ? `${item.value}/${pressure.value} mmHg`
                        : formatVital(key, item.value)}
                    </span>
                    {outs.length > 0 ? <Badge tone="danger">Fuera de rango</Badge> : null}
                  </dd>
                  <dd className="text-[13px] text-muted-foreground">
                    {formatWhen(item.at, now, timeZone)}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </Card>

      {canRecord ? (
        <Card>
          <CardHeader
            title="Cargar un control"
            description="Peso, presión, pulso, temperatura, saturación o glucemia."
          />
          <div className="p-5">
            <VitalSignForm residentId={residentId} defaults={defaults} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
