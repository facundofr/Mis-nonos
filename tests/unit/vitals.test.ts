import { describe, expect, it } from "vitest";

import { buildChart, niceStep, summarizeSeries, valueDomain } from "@/features/vitals/chart";
import {
  checkRange,
  describeOutOfRange,
  formatPressure,
  formatVital,
  latestValues,
  measuredKeys,
  outOfRange,
  REFERENCE_RANGES,
  VITAL_KEYS,
  VITALS,
} from "@/features/vitals/ranges";
import { parseDecimal, vitalSignSchema, voidVitalSignSchema } from "@/features/vitals/schemas";

// Signos vitales y controles (B2, docs/decisions/0033). Datos ficticios.

const form = (values: Record<string, string>) => ({
  measuredDate: "2026-12-09",
  measuredTime: "10:30",
  ...values,
});

describe("rangos de referencia", () => {
  it("cada medida con rango tiene un mínimo menor que el máximo; el peso no tiene", () => {
    expect(REFERENCE_RANGES.weightKg).toBeUndefined();
    for (const [key, range] of Object.entries(REFERENCE_RANGES)) {
      expect(range.min, key).toBeLessThan(range.max);
    }
    expect(VITAL_KEYS.every((key) => VITALS[key].unit.length > 0)).toBe(true);
  });

  it("marca lo bajo y lo alto, con los bordes adentro", () => {
    expect(checkRange("temperatureC", 37.5)).toBeNull();
    expect(checkRange("temperatureC", 35.5)).toBeNull();
    expect(checkRange("temperatureC", 38.2)).toMatchObject({ direction: "high", value: 38.2 });
    expect(checkRange("spo2", 89)).toMatchObject({ direction: "low" });
    expect(checkRange("weightKg", 300)).toBeNull();
    expect(checkRange("heartRate", null)).toBeNull();
  });

  it("lista lo que quedó fuera de rango en una toma", () => {
    const outs = outOfRange({ temperatureC: 38.4, spo2: 97, systolic: 165, diastolic: 95 });
    expect(outs.map((item) => item.key)).toEqual(["systolic", "diastolic", "temperatureC"]);
    expect(outOfRange({ weightKg: 70, heartRate: 72 })).toEqual([]);
    expect(describeOutOfRange(outs[2]!)).toBe(
      "Temperatura alta (38,4 °C; esperable 35,5 a 37,5 °C)",
    );
    expect(describeOutOfRange(checkRange("spo2", 88)!)).toBe(
      "Saturación de oxígeno baja (88 %; esperable 92 a 100 %)",
    );
  });

  it("dice qué medidas se tomaron, sin los valores", () => {
    expect(measuredKeys({ weightKg: 70, systolic: null, spo2: 95 })).toEqual(["weightKg", "spo2"]);
  });

  it("muestra los valores con coma decimal y la presión junta", () => {
    expect(formatVital("weightKg", 68.5)).toBe("68,5 kg");
    expect(formatVital("glucoseMgDl", 110)).toBe("110 mg/dL");
    expect(formatVital("temperatureC", 37, false)).toBe("37,0");
    expect(formatPressure({ systolic: 120, diastolic: 80 })).toBe("120/80 mmHg");
    expect(formatPressure({ systolic: null, diastolic: null })).toBeNull();
  });

  it("toma el último valor vigente de cada medida", () => {
    const at = (day: number) => new Date(Date.UTC(2026, 11, day, 13));
    const latest = latestValues([
      { measuredAt: at(9), voidedAt: at(9), weightKg: 60, systolic: null, diastolic: null },
      { measuredAt: at(8), voidedAt: null, weightKg: 68.5, systolic: null, diastolic: null },
      { measuredAt: at(7), voidedAt: null, weightKg: 69, systolic: 130, diastolic: 85 },
    ]);
    expect(latest.weightKg).toEqual({ key: "weightKg", value: 68.5, at: at(8) });
    expect(latest.systolic?.value).toBe(130);
    expect(latest.diastolic?.value).toBe(85);
    expect(latest.spo2).toBeUndefined();
  });
});

describe("formulario de un control", () => {
  it("acepta coma o punto y redondea a un decimal", () => {
    expect(parseDecimal("36,8")).toBe(36.8);
    expect(parseDecimal(" 68.55 ")).toBe(68.55);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("36,8,1")).toBe("invalid");
    expect(parseDecimal("abc")).toBe("invalid");
    const parsed = vitalSignSchema.parse(form({ weightKg: "68,55", temperatureC: "36.84" }));
    expect(parsed).toMatchObject({
      weightKg: 68.6,
      temperatureC: 36.8,
      systolic: null,
      notes: null,
    });
  });

  it("pide al menos una medida", () => {
    const result = vitalSignSchema.safeParse(form({}));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ["weightKg"],
      message: "Cargá al menos una medida.",
    });
  });

  it("la presión va completa y la máxima es mayor", () => {
    const half = vitalSignSchema.safeParse(form({ systolic: "120" }));
    expect(half.error?.issues[0]).toMatchObject({ path: ["diastolic"] });
    const other = vitalSignSchema.safeParse(form({ diastolic: "80" }));
    expect(other.error?.issues[0]).toMatchObject({ path: ["systolic"] });
    const inverted = vitalSignSchema.safeParse(form({ systolic: "80", diastolic: "90" }));
    expect(inverted.error?.issues[0]?.message).toBe("La máxima tiene que ser mayor que la mínima.");
    expect(vitalSignSchema.parse(form({ systolic: "120", diastolic: "80" }))).toMatchObject({
      systolic: 120,
      diastolic: 80,
    });
  });

  it("ataja errores de tipeo: fuera de los límites, no enteros o letras", () => {
    const issues = (values: Record<string, string>) =>
      vitalSignSchema.safeParse(form(values)).error?.issues.map((issue) => issue.message);
    expect(issues({ temperatureC: "380" })).toEqual(["Revisá el valor: entre 30 y 45 °C."]);
    expect(issues({ heartRate: "72,5" })).toEqual(["Escribí un número entero."]);
    expect(issues({ weightKg: "setenta" })).toEqual(["Escribí un número."]);
    expect(issues({ spo2: "101" })).toEqual(["Revisá el valor: entre 50 y 100 %."]);
  });

  it("valida la fecha, la hora y la observación", () => {
    const result = vitalSignSchema.safeParse({
      measuredDate: "09/12/2026",
      measuredTime: "25:00",
      weightKg: "70",
      notes: "x".repeat(201),
    });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      "measuredDate",
      "measuredTime",
      "notes",
    ]);
  });

  it("anular pide el motivo", () => {
    expect(voidVitalSignSchema.safeParse({ voidReason: "  " }).success).toBe(false);
    expect(voidVitalSignSchema.parse({ voidReason: " Era de otro paciente " })).toEqual({
      voidReason: "Era de otro paciente",
    });
  });
});

describe("gráfico", () => {
  const day = (value: number) => new Date(Date.UTC(2026, 10, value, 12));

  it("elige pasos redondos y un eje que incluye el rango", () => {
    expect(niceStep(10)).toBe(2.5);
    expect(niceStep(3)).toBe(1);
    expect(niceStep(0)).toBe(1);
    expect(niceStep(70, 4)).toBe(20);
    expect(valueDomain([36.5, 38.2], { min: 35.5, max: 37.5 })).toEqual({
      min: 35,
      max: 39,
      step: 1,
    });
    expect(valueDomain([36.6, 37.1], null)).toEqual({ min: 36.6, max: 37.2, step: 0.2 });
    expect(valueDomain([], null)).toEqual({ min: 0, max: 1, step: 1 });
    // Un solo valor: se abre un poco.
    const single = valueDomain([70], null);
    expect(single.min).toBeLessThan(70);
    expect(single.max).toBeGreaterThan(70);
  });

  it("arma la línea en orden de fechas y marca los puntos fuera de rango", () => {
    const geometry = buildChart(
      [
        {
          key: "temperatureC",
          points: [
            { at: day(3), value: 38.2 },
            { at: day(1), value: 36.5 },
            { at: day(2), value: 36.9 },
          ],
        },
      ],
      { min: 35.5, max: 37.5 },
    );
    const [line] = geometry.series;
    expect(line!.dots.map((dot) => dot.value)).toEqual([36.5, 36.9, 38.2]);
    expect(line!.dots.map((dot) => dot.outOfRange)).toEqual([false, false, true]);
    // De izquierda a derecha, dentro del área del gráfico.
    expect(line!.dots[0]!.x).toBe(geometry.plot.x);
    expect(line!.dots[2]!.x).toBe(geometry.plot.x + geometry.plot.width);
    expect(line!.path.startsWith(`M${line!.dots[0]!.x} `)).toBe(true);
    expect(line!.path.split("L")).toHaveLength(3);
    // Más alto el valor, más arriba (y menor).
    expect(line!.dots[2]!.y).toBeLessThan(line!.dots[0]!.y);
    expect(geometry.band).not.toBeNull();
    expect(geometry.band!.height).toBeGreaterThan(0);
    expect(geometry.yTicks.map((tick) => tick.value)).toEqual([35, 36, 37, 38, 39]);
    expect(geometry.xTicks).toHaveLength(3);
  });

  // Revisión de R3: en la presión (dos series, sin franja) cada serie marca
  // sus puntos con su propio rango.
  it("con dos series, marca los puntos fuera del rango de cada una", () => {
    const geometry = buildChart(
      [
        {
          key: "systolic",
          range: { min: 90, max: 140 },
          points: [
            { at: day(1), value: 120 },
            { at: day(2), value: 180 },
          ],
        },
        {
          key: "diastolic",
          range: { min: 60, max: 90 },
          points: [
            { at: day(1), value: 80 },
            { at: day(2), value: 110 },
          ],
        },
      ],
      null,
    );
    expect(geometry.band).toBeNull();
    expect(geometry.series.map((line) => line.dots.map((dot) => dot.outOfRange))).toEqual([
      [false, true],
      [false, true],
    ]);
  });

  it("con un solo control y sin rango, lo centra y no hay franja", () => {
    const geometry = buildChart([{ key: "weightKg", points: [{ at: day(1), value: 70 }] }], null);
    expect(geometry.band).toBeNull();
    const dot = geometry.series[0]!.dots[0]!;
    expect(dot.x).toBeCloseTo(geometry.plot.x + geometry.plot.width / 2, 0);
    expect(dot.outOfRange).toBe(false);
  });

  it("resume la serie para la descripción accesible", () => {
    const points = [
      { at: day(2), value: 89 },
      { at: day(1), value: 95 },
      { at: day(3), value: 93 },
    ];
    expect(summarizeSeries(points, { min: 92, max: 100 })).toEqual({
      count: 3,
      first: points[1],
      last: points[2],
      min: 89,
      max: 95,
      outOfRange: 1,
    });
    expect(summarizeSeries([], null)).toBeNull();
    expect(summarizeSeries(points, null)?.outOfRange).toBe(0);
  });
});
