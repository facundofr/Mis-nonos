import { describe, expect, it } from "vitest";

import { CARE_ALERT_RULES } from "@/db/schema/care";
import {
  ALERT_QUIET_DAYS,
  ALERT_RULE_LABELS,
  alertWindowKey,
  describeAlert,
  EMERGENCY_COUNT,
  outOfRangeDetail,
  quietRange,
  repeatedEmergencies,
  weightLoss,
  WEIGHT_LOSS_PERCENT,
} from "@/features/alerts/rules";
import { evaluateCareAlertEvent } from "@/features/alerts/service";
import { outOfRange } from "@/features/vitals/ranges";
import { EVENT_SUBSCRIPTIONS, QUEUES } from "@/lib/jobs/queues";
import type { Transaction } from "@/lib/db/client";

// Alertas por reglas, sin IA (A4, docs/decisions/0034). Datos ficticios.

const TZ = "America/Argentina/Buenos_Aires";
const day = (date: string, time = "12:00") => new Date(`${date}T${time}:00-03:00`);

describe("baja de peso", () => {
  it("avisa con 5 % o más respecto del peso más alto de los 30 días anteriores", () => {
    const result = weightLoss({ kg: 57, at: day("2026-12-09") }, [
      { kg: 58, at: day("2026-11-25") },
      { kg: 60, at: day("2026-11-15") },
    ]);
    expect(result).toEqual({
      fromKg: 60,
      toKg: 57,
      percent: 5,
      fromAt: day("2026-11-15").toISOString(),
    });
  });

  it("no avisa con menos de 5 %", () => {
    expect(
      weightLoss({ kg: 57.1, at: day("2026-12-09") }, [{ kg: 60, at: day("2026-11-15") }]),
    ).toBeNull();
    expect(WEIGHT_LOSS_PERCENT).toBe(5);
  });

  it("solo cuentan las tomas anteriores y dentro de los 30 días", () => {
    const at = day("2026-12-09");
    // 31 días antes: fuera de la ventana.
    expect(weightLoss({ kg: 50, at }, [{ kg: 60, at: day("2026-11-08") }])).toBeNull();
    // Una toma posterior (cargada con fecha atrasada la nueva) no cuenta.
    expect(weightLoss({ kg: 50, at }, [{ kg: 60, at: day("2026-12-10") }])).toBeNull();
    // Justo 30 días antes, sí.
    expect(weightLoss({ kg: 50, at }, [{ kg: 60, at: day("2026-11-09") }])?.percent).toBe(16.7);
    // Sin tomas previas no hay con qué comparar; subir de peso tampoco avisa.
    expect(weightLoss({ kg: 50, at }, [])).toBeNull();
    expect(weightLoss({ kg: 65, at }, [{ kg: 60, at: day("2026-12-01") }])).toBeNull();
  });
});

describe("emergencias repetidas", () => {
  const at = day("2026-12-09");

  it("avisa con 3 o más en 30 días, contando la nueva", () => {
    expect(EMERGENCY_COUNT).toBe(3);
    const dates = [day("2026-11-12"), day("2026-11-30"), at];
    expect(repeatedEmergencies(dates, at)).toEqual({ count: 3, days: 30, at });
  });

  it("no avisa con 2, ni con una tercera de hace más de 30 días", () => {
    expect(repeatedEmergencies([day("2026-11-30"), at], at)).toBeNull();
    expect(repeatedEmergencies([day("2026-11-08"), day("2026-11-30"), at], at)).toBeNull();
  });

  it("una emergencia cargada con fecha atrasada cuenta en las ventanas que terminan después", () => {
    const late = day("2026-11-20");
    const dates = [late, day("2026-11-25"), day("2026-12-01")];
    expect(repeatedEmergencies(dates, late)).toEqual({
      count: 3,
      days: 30,
      at: day("2026-12-01"),
    });
    // Una que queda a más de 30 días de la nueva no arma ventana con ella.
    expect(repeatedEmergencies([late, day("2026-12-25"), day("2026-12-26")], late)).toBeNull();
  });

  it("se queda con la ventana con más emergencias", () => {
    const dates = [at, day("2026-12-10"), day("2026-12-11"), day("2026-12-12")];
    expect(repeatedEmergencies(dates, at)?.count).toBe(4);
  });
});

describe("control fuera de rango", () => {
  it("guarda solo medida, valor y dirección", () => {
    const detail = outOfRangeDetail(outOfRange({ temperatureC: 38.4, spo2: 97 }));
    expect(detail).toEqual({ items: [{ key: "temperatureC", value: 38.4, direction: "high" }] });
    expect(outOfRangeDetail(outOfRange({ temperatureC: 36.5 }))).toBeNull();
  });
});

describe("ventanas y silencio", () => {
  it("la ventana es la fecha de la sede del hecho", () => {
    // 01:30 del 10 en UTC = 22:30 del 9 en Argentina.
    expect(alertWindowKey(new Date("2026-12-10T01:30:00Z"), TZ)).toBe("2026-12-09");
  });

  it("el control fuera de rango se silencia solo el mismo día; las otras, 30 días", () => {
    expect(quietRange("vital_out_of_range", day("2026-12-09"), TZ)).toEqual({
      from: "2026-12-09",
      to: "2026-12-09",
    });
    expect(quietRange("weight_loss", day("2026-12-09"), TZ)).toEqual({
      from: "2026-11-10",
      to: "2027-01-07",
    });
    expect(ALERT_QUIET_DAYS.repeated_emergencies).toBe(30);
  });
});

describe("textos", () => {
  it("cada regla tiene su nombre", () => {
    for (const rule of CARE_ALERT_RULES) expect(ALERT_RULE_LABELS[rule]).toBeTruthy();
  });

  it("describen la alerta con los números", () => {
    expect(
      describeAlert("weight_loss", { fromKg: 60, toKg: 56.5, percent: 5.8, fromAt: "x" }),
    ).toBe("Bajó 5,8 % en 30 días (de 60,0 kg a 56,5 kg).");
    expect(describeAlert("repeated_emergencies", { count: 3, days: 30 })).toBe(
      "3 emergencias en 30 días.",
    );
    expect(
      describeAlert("vital_out_of_range", {
        items: [
          { key: "temperatureC", value: 38.4, direction: "high" },
          { key: "spo2", value: 88, direction: "low" },
          { key: "inventada", value: 1, direction: "low" },
        ],
      }),
    ).toBe(
      "Temperatura alta (38,4 °C; esperable 35,5 a 37,5 °C); Saturación de oxígeno baja (88 %; esperable 92 a 100 %).",
    );
  });
});

describe("cola de alertas", () => {
  it("escucha los controles y las emergencias nuevas", () => {
    expect(EVENT_SUBSCRIPTIONS["vitals.recorded"]).toEqual([QUEUES.evaluateCareAlerts.name]);
    expect(EVENT_SUBSCRIPTIONS["emergency.recorded"]).toEqual([QUEUES.evaluateCareAlerts.name]);
  });

  it("ignora eventos sin entidad o de otro tipo sin tocar la base", async () => {
    const tx = {} as Transaction;
    await expect(
      evaluateCareAlertEvent(tx, { organizationId: "o", type: "vitals.recorded", entityId: null }),
    ).resolves.toEqual([]);
    await expect(
      evaluateCareAlertEvent(tx, { organizationId: "o", type: "otra.cosa", entityId: "x" }),
    ).resolves.toEqual([]);
  });
});
