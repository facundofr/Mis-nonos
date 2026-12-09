import { describe, expect, it } from "vitest";

import {
  currentMonth,
  monthBounds,
  monthLabel,
  monthParamSchema,
  recentMonths,
} from "@/features/care/evolutions-export";

const AR = "America/Argentina/Buenos_Aires";

describe("PDF mensual de evoluciones: meses", () => {
  it("acepta AAAA-MM y rechaza otros formatos o meses demasiado viejos", () => {
    expect(monthParamSchema.safeParse("2026-12").success).toBe(true);
    for (const value of ["2026-13", "2026-1", "26-12", "2026/12", "1999-12", ""]) {
      expect(monthParamSchema.safeParse(value).success, value).toBe(false);
    }
  });

  it("el mes en curso es el de la sede, no el de UTC", () => {
    // 1 de enero a las 02:00 UTC: en Buenos Aires todavía es 31 de diciembre.
    expect(currentMonth(new Date("2027-01-01T02:00:00Z"), AR)).toBe("2026-12");
    expect(currentMonth(new Date("2027-01-01T04:00:00Z"), AR)).toBe("2027-01");
  });

  it("los límites van de las 00:00 del día 1 al día 1 del mes siguiente, en hora de la sede", () => {
    const { from, to } = monthBounds("2026-12", AR);
    expect(from.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(to.toISOString()).toBe("2027-01-01T03:00:00.000Z");
    expect(monthBounds("2026-02", AR).to.toISOString()).toBe("2026-03-01T03:00:00.000Z");
  });

  it("nombra el mes en castellano", () => {
    expect(monthLabel("2026-12")).toBe("diciembre de 2026");
    expect(monthLabel("2027-01")).toBe("enero de 2027");
  });

  it("ofrece el mes de hoy y los anteriores, cruzando el año", () => {
    expect(recentMonths("2027-02-15", 4)).toEqual(["2027-02", "2027-01", "2026-12", "2026-11"]);
    expect(recentMonths("2026-12-01")).toHaveLength(12);
    expect(recentMonths("2026-12-01").at(-1)).toBe("2026-01");
  });
});
