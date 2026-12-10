import {
  buildChart,
  DEFAULT_BOX,
  summarizeSeries,
  type ChartPoint,
  type ChartSeries,
} from "@/features/vitals/chart";
import { formatVital, REFERENCE_RANGES, VITALS, type VitalKey } from "@/features/vitals/ranges";
import { formatDate, formatDateTime } from "@/lib/time/format";

/*
 * Gráfico de un signo vital (B2): SVG propio, sin librerías ni JavaScript en
 * el navegador. Accesible: el SVG tiene título y descripción (cuántos
 * controles, el último, el mínimo y el máximo) y debajo hay una tabla con los
 * mismos datos. El estado fuera de rango no depende solo del color: el punto
 * es más grande y la tabla lo dice.
 */

const SERIES_CLASSES = ["stroke-primary-ink", "stroke-muted-foreground"] as const;
const DOT_CLASSES = ["fill-primary-ink", "fill-muted-foreground"] as const;

function shortDate(date: Date, timeZone: string): string {
  return formatDate(date, timeZone).slice(0, 5);
}

export function VitalsChart({
  id,
  title,
  series,
  rangeKey,
  timeZone,
}: {
  /** Prefijo único de los id del gráfico en la página. */
  id: string;
  title: string;
  /** Una serie (o dos: la presión máxima y la mínima). */
  series: { key: VitalKey; points: ChartPoint[] }[];
  /** La medida de la que se toma la franja de referencia (con dos series, ninguna). */
  rangeKey: VitalKey | null;
  timeZone: string;
}) {
  const range = rangeKey ? (REFERENCE_RANGES[rangeKey] ?? null) : null;
  // Cada serie marca sus puntos con su propio rango (la presión máxima y la
  // mínima tienen rangos distintos); la franja, solo con una serie.
  const geometry = buildChart(
    series.map((item) => ({ ...item, range: REFERENCE_RANGES[item.key] ?? null })) as ChartSeries[],
    range,
  );
  const summaries = series.map((item) => ({
    key: item.key,
    summary: summarizeSeries(item.points, REFERENCE_RANGES[item.key] ?? null),
  }));
  const description = summaries
    .map(({ key, summary }) =>
      summary
        ? `${VITALS[key].label}: ${summary.count} ${summary.count === 1 ? "control" : "controles"} del ${shortDate(summary.first.at, timeZone)} al ${shortDate(summary.last.at, timeZone)}. Último: ${formatVital(key, summary.last.value)}. Mínimo ${formatVital(key, summary.min)}, máximo ${formatVital(key, summary.max)}.${summary.outOfRange > 0 ? ` ${summary.outOfRange} fuera del rango esperable.` : ""}`
        : `${VITALS[key].label}: sin controles.`,
    )
    .join(" ");
  const titleId = `${id}-titulo`;
  const descriptionId = `${id}-descripcion`;
  const unit = VITALS[series[0]!.key].unit;
  const rows = series
    .flatMap((item) => item.points.map((point) => ({ key: item.key, ...point })))
    .toSorted((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <figure className="flex flex-col gap-2">
      <svg
        role="img"
        aria-labelledby={`${titleId} ${descriptionId}`}
        viewBox={`0 0 ${DEFAULT_BOX.width} ${DEFAULT_BOX.height}`}
        className="h-auto w-full max-w-xl text-muted-foreground"
      >
        <title id={titleId}>{title}</title>
        <desc id={descriptionId}>{description}</desc>
        {geometry.band ? (
          <rect
            x={geometry.plot.x}
            y={geometry.band.y}
            width={geometry.plot.width}
            height={geometry.band.height}
            className="fill-success/60"
          />
        ) : null}
        {geometry.yTicks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={geometry.plot.x}
              x2={geometry.plot.x + geometry.plot.width}
              y1={tick.y}
              y2={tick.y}
              className="stroke-border"
              strokeWidth={1}
            />
            <text
              x={geometry.plot.x - 6}
              y={tick.y + 4}
              textAnchor="end"
              className="fill-muted-foreground text-[11px]"
            >
              {String(tick.value).replace(".", ",")}
            </text>
          </g>
        ))}
        {geometry.xTicks.map((tick, index) => (
          <text
            key={index}
            x={tick.x}
            y={geometry.plot.y + geometry.plot.height + 18}
            textAnchor={index === 0 ? "start" : index === 2 ? "end" : "middle"}
            className="fill-muted-foreground text-[11px]"
          >
            {shortDate(tick.at, timeZone)}
          </text>
        ))}
        {geometry.series.map((item, index) => (
          <g key={item.key}>
            <path
              d={item.path}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              className={SERIES_CLASSES[index % 2]}
            />
            {item.dots.map((dot, dotIndex) => (
              <circle
                key={dotIndex}
                cx={dot.x}
                cy={dot.y}
                r={dot.outOfRange ? 5 : 3.5}
                className={
                  dot.outOfRange
                    ? "fill-destructive stroke-card"
                    : `${DOT_CLASSES[index % 2]} stroke-card`
                }
                strokeWidth={1.5}
              />
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
        {series.length > 1
          ? series.map((item, index) => (
              <span key={item.key} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`inline-block h-0.5 w-4 ${index === 0 ? "bg-primary-ink" : "bg-muted-foreground"}`}
                />
                {VITALS[item.key].short}
              </span>
            ))
          : null}
        {range ? (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block size-3 rounded-sm bg-success" />
            Esperable: {formatVital(rangeKey!, range.min, false)} a{" "}
            {formatVital(rangeKey!, range.max)}
          </span>
        ) : null}
        <span>Valores en {unit}.</span>
      </figcaption>
      <details className="rounded-lg border">
        <summary className="flex h-10 cursor-pointer items-center px-3 text-sm font-medium">
          Ver los datos en una tabla
        </summary>
        <div className="overflow-x-auto px-3 pb-3">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{title}: datos del gráfico</caption>
            <thead>
              <tr className="text-muted-foreground">
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Fecha y hora
                </th>
                {series.length > 1 ? (
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Medida
                  </th>
                ) : null}
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Valor
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => {
                const rowRange = REFERENCE_RANGES[row.key];
                const out = rowRange && (row.value < rowRange.min || row.value > rowRange.max);
                return (
                  <tr key={`${row.key}-${rowIndex}`} className="border-t">
                    <td className="py-1.5 pr-3 tabular-nums">{formatDateTime(row.at, timeZone)}</td>
                    {series.length > 1 ? (
                      <td className="py-1.5 pr-3">{VITALS[row.key].short}</td>
                    ) : null}
                    <td className="py-1.5 pr-3 tabular-nums">
                      {formatVital(row.key, row.value)}
                      {out ? (
                        <span className="font-medium text-destructive"> · fuera de rango</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
