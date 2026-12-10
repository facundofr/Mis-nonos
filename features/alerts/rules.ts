import type { CareAlertRule } from "@/db/schema/care";
import { localDateKey, toLocal } from "@/lib/time/zoned";

import {
  describeOutOfRange,
  formatVital,
  REFERENCE_RANGES,
  VITAL_KEYS,
  type OutOfRange,
  type VitalKey,
} from "../vitals/ranges";

/*
 * Alertas por reglas, sin IA (A4 del roadmap, docs/decisions/0034). Puro:
 * qué regla se cumple y con qué números. El worker las evalúa cuando llega
 * un control o una emergencia (features/alerts/service.ts). No lee el texto
 * de las evoluciones.
 */

/** Baja de peso que avisa: 5 % o más… */
export const WEIGHT_LOSS_PERCENT = 5;
/** …respecto del peso más alto de los 30 días anteriores. */
export const WEIGHT_WINDOW_DAYS = 30;
/** Emergencias que avisan: 3 o más… */
export const EMERGENCY_COUNT = 3;
/** …en 30 días (contando la nueva). */
export const EMERGENCY_WINDOW_DAYS = 30;

const DAY_MS = 24 * 3600 * 1000;

export const ALERT_RULE_LABELS: Record<CareAlertRule, string> = {
  weight_loss: "Bajó de peso",
  repeated_emergencies: "Emergencias repetidas",
  vital_out_of_range: "Control fuera de rango",
};

/**
 * Cuántos días después de una alerta no se repite la misma regla para el
 * paciente: la baja de peso y las emergencias miran 30 días, así que se
 * avisa una vez por ventana. El control fuera de rango, una vez por día
 * (si a la tarde vuelve a dar fiebre, ya hay una alerta abierta de hoy).
 */
export const ALERT_QUIET_DAYS: Record<CareAlertRule, number> = {
  weight_loss: WEIGHT_WINDOW_DAYS,
  repeated_emergencies: EMERGENCY_WINDOW_DAYS,
  vital_out_of_range: 1,
};

export interface WeightPoint {
  kg: number;
  at: Date;
}

export interface WeightLossDetail {
  fromKg: number;
  toKg: number;
  /** Con un decimal. */
  percent: number;
  fromAt: string;
}

/**
 * ¿El peso nuevo es 5 % o más menor que el más alto de los 30 días
 * anteriores? Solo cuentan las tomas de antes de la nueva y dentro de la
 * ventana.
 */
export function weightLoss(current: WeightPoint, previous: WeightPoint[]): WeightLossDetail | null {
  const since = current.at.getTime() - WEIGHT_WINDOW_DAYS * DAY_MS;
  const window = previous.filter(
    (point) => point.at.getTime() >= since && point.at.getTime() < current.at.getTime(),
  );
  if (window.length === 0) return null;
  const highest = window.reduce((best, point) => (point.kg > best.kg ? point : best));
  const percent = ((highest.kg - current.kg) / highest.kg) * 100;
  // Un margen mínimo para no perder 4,9999 por el redondeo del número.
  if (percent < WEIGHT_LOSS_PERCENT - 1e-9) return null;
  return {
    fromKg: highest.kg,
    toKg: current.kg,
    percent: Math.round(percent * 10) / 10,
    fromAt: highest.at.toISOString(),
  };
}

export interface EmergencyCountDetail {
  count: number;
  days: number;
  /** Fin de la ventana de 30 días con más emergencias (la que dispara la alerta). */
  at: Date;
}

/**
 * ¿Hay 3 emergencias o más en alguna ventana de 30 días que incluya a la
 * emergencia nueva (`at`)? `startedAt` son los inicios de las emergencias
 * del paciente (incluida la nueva). Mira también las ventanas que terminan
 * después, por si la nueva se cargó con fecha atrasada.
 */
export function repeatedEmergencies(startedAt: Date[], at: Date): EmergencyCountDetail | null {
  const window = EMERGENCY_WINDOW_DAYS * DAY_MS;
  const times = startedAt.map((date) => date.getTime());
  let best: EmergencyCountDetail | null = null;
  // Cada ventana candidata termina en una emergencia entre `at` y `at` + 30 días.
  for (const end of times) {
    if (end < at.getTime() || end >= at.getTime() + window) continue;
    const count = times.filter((time) => time > end - window && time <= end).length;
    if (count >= EMERGENCY_COUNT && (!best || count > best.count)) {
      best = { count, days: EMERGENCY_WINDOW_DAYS, at: new Date(end) };
    }
  }
  return best;
}

export interface OutOfRangeDetail {
  items: { key: VitalKey; value: number; direction: "low" | "high" }[];
}

export function outOfRangeDetail(items: OutOfRange[]): OutOfRangeDetail | null {
  if (items.length === 0) return null;
  return {
    items: items.map(({ key, value, direction }) => ({ key, value, direction })),
  };
}

/** La ventana de una alerta: la fecha (en la sede) del hecho que la disparó. */
export function alertWindowKey(at: Date, timeZone: string): string {
  return localDateKey(toLocal(at, timeZone));
}

/**
 * Entre qué ventanas una alerta anterior de la misma regla "tapa" a la
 * nueva: las que quedan a menos de `ALERT_QUIET_DAYS` días, para atrás o
 * para adelante (un control cargado con fecha atrasada no repite el aviso).
 */
export function quietRange(
  rule: CareAlertRule,
  at: Date,
  timeZone: string,
): { from: string; to: string } {
  const days = ALERT_QUIET_DAYS[rule] - 1;
  return {
    from: alertWindowKey(new Date(at.getTime() - days * DAY_MS), timeZone),
    to: alertWindowKey(new Date(at.getTime() + days * DAY_MS), timeZone),
  };
}

const kg = (value: number) => formatVital("weightKg", value);

/** Qué pasó, en una línea, para la pantalla (no para el aviso: ahí van solo los nombres). */
export function describeAlert(rule: CareAlertRule, detail: Record<string, unknown>): string {
  if (rule === "weight_loss") {
    const value = detail as unknown as WeightLossDetail;
    return `Bajó ${String(value.percent).replace(".", ",")} % en ${WEIGHT_WINDOW_DAYS} días (de ${kg(value.fromKg)} a ${kg(value.toKg)}).`;
  }
  if (rule === "repeated_emergencies") {
    const value = detail as unknown as EmergencyCountDetail;
    return `${value.count} emergencias en ${value.days} días.`;
  }
  const value = detail as unknown as OutOfRangeDetail;
  const items = (value.items ?? []).filter((item) => VITAL_KEYS.includes(item.key));
  return `${items
    .map((item) => {
      const range = REFERENCE_RANGES[item.key];
      return range ? describeOutOfRange({ ...item, range }) : item.key;
    })
    .join("; ")}.`;
}
