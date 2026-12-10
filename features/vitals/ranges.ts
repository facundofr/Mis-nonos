/*
 * Signos vitales (B2 del roadmap, docs/decisions/0033): qué se mide, en qué
 * unidad y qué rango se considera esperable en un adulto mayor. Son rangos
 * de referencia generales, en código (no hay datos de pacientes): sirven
 * para marcar un control "fuera de rango" y avisar (A4), no para indicar
 * tratamientos. Los tiene que validar la médica de la residencia; si cambian,
 * cambian acá y en la decisión.
 *
 * El peso no tiene rango: depende de cada persona. Lo que avisa es la baja
 * de peso (features/alerts/rules.ts).
 */

export const VITAL_KEYS = [
  "weightKg",
  "systolic",
  "diastolic",
  "heartRate",
  "temperatureC",
  "spo2",
  "glucoseMgDl",
] as const;
export type VitalKey = (typeof VITAL_KEYS)[number];

export type VitalValues = Record<VitalKey, number | null>;

export interface VitalDefinition {
  label: string;
  /** Nombre corto, para tablas y gráficos. */
  short: string;
  unit: string;
  /** Decimales para mostrar. */
  decimals: number;
}

export const VITALS: Record<VitalKey, VitalDefinition> = {
  weightKg: { label: "Peso", short: "Peso", unit: "kg", decimals: 1 },
  systolic: { label: "Presión máxima (sistólica)", short: "Máx.", unit: "mmHg", decimals: 0 },
  diastolic: { label: "Presión mínima (diastólica)", short: "Mín.", unit: "mmHg", decimals: 0 },
  heartRate: { label: "Frecuencia cardíaca", short: "Pulso", unit: "lpm", decimals: 0 },
  temperatureC: { label: "Temperatura", short: "Temp.", unit: "°C", decimals: 1 },
  spo2: { label: "Saturación de oxígeno", short: "Sat. O₂", unit: "%", decimals: 0 },
  glucoseMgDl: { label: "Glucemia", short: "Glucemia", unit: "mg/dL", decimals: 0 },
};

export interface ReferenceRange {
  min: number;
  max: number;
}

/**
 * Rangos de referencia (inclusive). Un valor menor que `min` o mayor que
 * `max` está fuera de rango. Ver docs/decisions/0033 para el porqué de cada
 * uno.
 */
export const REFERENCE_RANGES: Partial<Record<VitalKey, ReferenceRange>> = {
  systolic: { min: 90, max: 140 },
  diastolic: { min: 60, max: 90 },
  heartRate: { min: 50, max: 100 },
  temperatureC: { min: 35.5, max: 37.5 },
  spo2: { min: 92, max: 100 },
  glucoseMgDl: { min: 70, max: 180 },
};

export interface OutOfRange {
  key: VitalKey;
  value: number;
  direction: "low" | "high";
  range: ReferenceRange;
}

/** Si un valor está fuera de su rango de referencia, cuál y hacia dónde. */
export function checkRange(key: VitalKey, value: number | null): OutOfRange | null {
  const range = REFERENCE_RANGES[key];
  if (value === null || !range) return null;
  if (value < range.min) return { key, value, direction: "low", range };
  if (value > range.max) return { key, value, direction: "high", range };
  return null;
}

/** Las medidas de una toma que quedaron fuera de rango, en el orden de VITAL_KEYS. */
export function outOfRange(values: Partial<VitalValues>): OutOfRange[] {
  return VITAL_KEYS.map((key) => checkRange(key, values[key] ?? null)).filter(
    (item): item is OutOfRange => item !== null,
  );
}

/** Qué medidas tiene una toma (para la auditoría: sin los valores). */
export function measuredKeys(values: Partial<VitalValues>): VitalKey[] {
  return VITAL_KEYS.filter((key) => values[key] !== null && values[key] !== undefined);
}

const numberFormats = new Map<number, Intl.NumberFormat>();

/** "36,8 °C", "120 mmHg": con coma decimal, como se escribe en Argentina. */
export function formatVital(key: VitalKey, value: number, withUnit = true): string {
  const { decimals, unit } = VITALS[key];
  let format = numberFormats.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat("es-AR", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    numberFormats.set(decimals, format);
  }
  const text = format.format(value);
  if (!withUnit) return text;
  return unit === "%" ? `${text} %` : `${text} ${unit}`;
}

/** "120/80 mmHg" o null si la toma no tiene presión. */
export function formatPressure(values: Pick<VitalValues, "systolic" | "diastolic">): string | null {
  if (values.systolic === null || values.diastolic === null) return null;
  return `${values.systolic}/${values.diastolic} mmHg`;
}

/** "Temperatura alta (38,2 °C; esperable 35,5 a 37,5)". */
export function describeOutOfRange(item: OutOfRange): string {
  const { label } = VITALS[item.key];
  const direction = item.direction === "low" ? "baja" : "alta";
  return `${label} ${direction} (${formatVital(item.key, item.value)}; esperable ${formatVital(
    item.key,
    item.range.min,
    false,
  )} a ${formatVital(item.key, item.range.max)})`;
}

export interface LatestValue {
  key: VitalKey;
  value: number;
  at: Date;
}

/**
 * El último valor vigente de cada medida (las tomas vienen de la más nueva a
 * la más vieja; las anuladas no cuentan). La máxima y la mínima van siempre
 * juntas (lo exige la base), así que salen de la misma toma.
 */
export function latestValues(
  rows: readonly (Partial<VitalValues> & { measuredAt: Date; voidedAt: Date | null })[],
): Partial<Record<VitalKey, LatestValue>> {
  const result: Partial<Record<VitalKey, LatestValue>> = {};
  for (const row of rows) {
    if (row.voidedAt) continue;
    for (const key of VITAL_KEYS) {
      const value = row[key];
      if (value === null || value === undefined || result[key]) continue;
      result[key] = { key, value, at: row.measuredAt };
    }
  }
  return result;
}
