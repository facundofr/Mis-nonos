import { z } from "zod";

import { CARE_SHORT_TEXT_MAX_LENGTH, VITAL_LIMITS, VITAL_NOTES_MAX_LENGTH } from "@/db/schema/care";

import { VITALS, type VitalKey } from "./ranges";

/*
 * Validación de un control de signos vitales (B2 del roadmap). Se escriben
 * con coma o con punto ("36,8" o "36.8"). Todas las medidas son opcionales,
 * pero al menos una; la presión va completa (máxima y mínima).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const absentAsEmpty = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === undefined || value === null ? "" : value), schema);

/** "36,8" → 36.8; vacío → null. Lo que no es un número, error. */
export function parseDecimal(value: string): number | null | "invalid" {
  const trimmed = value.trim().replace(/\s+/g, "");
  if (trimmed === "") return null;
  if (!/^\d{1,4}([.,]\d{1,2})?$/.test(trimmed)) return "invalid";
  return Number(trimmed.replace(",", "."));
}

const measure = (key: VitalKey, integer: boolean) => {
  const { min, max } = VITAL_LIMITS[key];
  const { unit } = VITALS[key];
  const rangeMessage = `Revisá el valor: entre ${min} y ${max} ${unit}.`;
  return absentAsEmpty(
    z.string().transform((value, context) => {
      const parsed = parseDecimal(value);
      if (parsed === null) return null;
      if (parsed === "invalid" || (integer && !Number.isInteger(parsed))) {
        context.addIssue({
          code: "custom",
          message: integer ? "Escribí un número entero." : "Escribí un número.",
        });
        return z.NEVER;
      }
      if (parsed < min || parsed > max) {
        context.addIssue({ code: "custom", message: rangeMessage });
        return z.NEVER;
      }
      // Con un decimal, como lo guarda la base.
      return integer ? parsed : Math.round(parsed * 10) / 10;
    }),
  );
};

export const vitalSignSchema = z
  .object({
    measuredDate: absentAsEmpty(
      z
        .string()
        .trim()
        .refine((value) => ISO_DATE.test(value) && value >= "2000-01-01", "Elegí la fecha."),
    ),
    measuredTime: absentAsEmpty(
      z
        .string()
        .trim()
        .refine((value) => TIME.test(value), "Elegí la hora."),
    ),
    weightKg: measure("weightKg", false),
    systolic: measure("systolic", true),
    diastolic: measure("diastolic", true),
    heartRate: measure("heartRate", true),
    temperatureC: measure("temperatureC", false),
    spo2: measure("spo2", true),
    glucoseMgDl: measure("glucoseMgDl", true),
    notes: absentAsEmpty(
      z
        .string()
        .trim()
        .max(VITAL_NOTES_MAX_LENGTH, `Como máximo ${VITAL_NOTES_MAX_LENGTH} caracteres.`)
        .transform((value) => value || null),
    ),
  })
  .superRefine((value, context) => {
    const values = [
      value.weightKg,
      value.systolic,
      value.diastolic,
      value.heartRate,
      value.temperatureC,
      value.spo2,
      value.glucoseMgDl,
    ];
    if (values.every((item) => item === null)) {
      context.addIssue({
        code: "custom",
        path: ["weightKg"],
        message: "Cargá al menos una medida.",
      });
    }
    if ((value.systolic === null) !== (value.diastolic === null)) {
      context.addIssue({
        code: "custom",
        path: [value.systolic === null ? "systolic" : "diastolic"],
        message: "La presión va completa: la máxima y la mínima.",
      });
    } else if (
      value.systolic !== null &&
      value.diastolic !== null &&
      value.systolic <= value.diastolic
    ) {
      context.addIssue({
        code: "custom",
        path: ["systolic"],
        message: "La máxima tiene que ser mayor que la mínima.",
      });
    }
  });
export type VitalSignInput = z.infer<typeof vitalSignSchema>;

export const voidVitalSignSchema = z.object({
  voidReason: absentAsEmpty(
    z
      .string()
      .trim()
      .min(1, "Escribí por qué se anula.")
      .max(CARE_SHORT_TEXT_MAX_LENGTH, `Como máximo ${CARE_SHORT_TEXT_MAX_LENGTH} caracteres.`),
  ),
});
export type VoidVitalSignInput = z.infer<typeof voidVitalSignSchema>;
