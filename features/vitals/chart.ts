/*
 * Gráfico de un signo vital (B2 del roadmap): la geometría de un SVG propio,
 * sin librerías. Puro: lo usa el componente (components/vitals) y lo prueban
 * las pruebas unitarias. La lectura accesible (título, descripción y tabla)
 * la arma el componente con `describeSeries`.
 */

import type { ReferenceRange } from "./ranges";

export interface ChartPoint {
  at: Date;
  value: number;
}

export interface ChartSeries {
  key: string;
  points: ChartPoint[];
  /**
   * El rango con el que se marcan sus puntos fuera de rango. Si no viene, el
   * del gráfico (con dos series, la presión máxima y la mínima tienen cada
   * una el suyo y el gráfico no dibuja franja).
   */
  range?: ReferenceRange | null;
}

export interface ChartBox {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

/** Del ancho de un teléfono: en pantallas más anchas el SVG se agranda entero. */
export const DEFAULT_BOX: ChartBox = {
  width: 360,
  height: 190,
  padding: { top: 12, right: 12, bottom: 26, left: 38 },
};

export interface ChartDot {
  x: number;
  y: number;
  value: number;
  at: Date;
  outOfRange: boolean;
}

export interface ChartGeometry {
  series: { key: string; path: string; dots: ChartDot[] }[];
  yTicks: { y: number; value: number }[];
  xTicks: { x: number; at: Date }[];
  /** La franja del rango de referencia, si hay. */
  band: { y: number; height: number } | null;
  plot: { x: number; y: number; width: number; height: number };
}

const DAY_MS = 24 * 3600 * 1000;

/** Un paso "redondo" (1, 2, 2,5 o 5 por una potencia de 10) para ~`count` marcas. */
export function niceStep(span: number, count = 4): number {
  if (!(span > 0)) return 1;
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice =
    fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/** Los límites del eje vertical: los valores y el rango, con un poco de aire, en pasos redondos. */
export function valueDomain(
  values: number[],
  range: ReferenceRange | null,
): { min: number; max: number; step: number } {
  const all = range ? [...values, range.min, range.max] : values;
  if (all.length === 0) return { min: 0, max: 1, step: 1 };
  let low = Math.min(...all);
  let high = Math.max(...all);
  if (low === high) {
    const pad = Math.abs(low) * 0.05 || 1;
    low -= pad;
    high += pad;
  }
  const step = niceStep(high - low);
  // Redondeo para que 0,2 × 183 no quede en 36,600000000000001.
  const clean = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    min: clean(Math.floor(clean(low / step)) * step),
    max: clean(Math.ceil(clean(high / step)) * step),
    step,
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * Arma el gráfico: líneas por serie (ordenadas en el tiempo), puntos marcados
 * si quedan fuera del rango, marcas de los ejes y la franja del rango.
 */
export function buildChart(
  series: ChartSeries[],
  range: ReferenceRange | null,
  box: ChartBox = DEFAULT_BOX,
): ChartGeometry {
  const plot = {
    x: box.padding.left,
    y: box.padding.top,
    width: box.width - box.padding.left - box.padding.right,
    height: box.height - box.padding.top - box.padding.bottom,
  };
  const points = series.flatMap((item) => item.points);
  const times = points.map((point) => point.at.getTime());
  let start = times.length > 0 ? Math.min(...times) : 0;
  let end = times.length > 0 ? Math.max(...times) : DAY_MS;
  if (start === end) {
    start -= DAY_MS;
    end += DAY_MS;
  }
  const domain = valueDomain(
    points.map((point) => point.value),
    range,
  );
  const xOf = (at: Date) => round(plot.x + ((at.getTime() - start) / (end - start)) * plot.width);
  const yOf = (value: number) =>
    round(plot.y + plot.height - ((value - domain.min) / (domain.max - domain.min)) * plot.height);

  const yTicks: ChartGeometry["yTicks"] = [];
  for (let value = domain.min; value <= domain.max + domain.step / 1000; value += domain.step) {
    const clean = Math.round(value * 1000) / 1000;
    yTicks.push({ value: clean, y: yOf(clean) });
  }

  const xTicks: ChartGeometry["xTicks"] = [
    { at: new Date(start), x: xOf(new Date(start)) },
    { at: new Date((start + end) / 2), x: xOf(new Date((start + end) / 2)) },
    { at: new Date(end), x: xOf(new Date(end)) },
  ];

  return {
    plot,
    yTicks,
    xTicks,
    band: range
      ? { y: yOf(Math.min(range.max, domain.max)), height: round(yOf(range.min) - yOf(range.max)) }
      : null,
    series: series.map((item) => {
      const sorted = item.points.toSorted((a, b) => a.at.getTime() - b.at.getTime());
      const dotRange = item.range !== undefined ? item.range : range;
      const dots = sorted.map((point) => ({
        x: xOf(point.at),
        y: yOf(point.value),
        value: point.value,
        at: point.at,
        outOfRange: dotRange !== null && (point.value < dotRange.min || point.value > dotRange.max),
      }));
      return {
        key: item.key,
        dots,
        path: dots.map((dot, index) => `${index === 0 ? "M" : "L"}${dot.x} ${dot.y}`).join(" "),
      };
    }),
  };
}

export interface SeriesSummary {
  count: number;
  first: ChartPoint;
  last: ChartPoint;
  min: number;
  max: number;
  outOfRange: number;
}

/** Lo que dice la descripción del gráfico: cuántos, desde cuándo, el último, mínimo y máximo. */
export function summarizeSeries(
  points: ChartPoint[],
  range: ReferenceRange | null,
): SeriesSummary | null {
  if (points.length === 0) return null;
  const sorted = points.toSorted((a, b) => a.at.getTime() - b.at.getTime());
  const values = sorted.map((point) => point.value);
  return {
    count: sorted.length,
    first: sorted[0]!,
    last: sorted.at(-1)!,
    min: Math.min(...values),
    max: Math.max(...values),
    outOfRange: range ? values.filter((value) => value < range.min || value > range.max).length : 0,
  };
}
