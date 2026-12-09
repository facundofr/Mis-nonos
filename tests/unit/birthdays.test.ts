import { describe, expect, it } from "vitest";

import {
  birthdayInYear,
  birthdayMonthDays,
  birthdayWhen,
  isLeapYear,
  localToday,
  upcomingBirthdays,
  type BirthdayCandidate,
} from "@/features/residents/birthdays";

// Cumpleaños en Inicio (D15). Datos ficticios.

const candidate = (
  id: string,
  birthDate: string,
  lastName = "Prueba",
  firstName = "Ana",
): BirthdayCandidate => ({ id, firstName, lastName, birthDate, roomLabel: null });

describe("cumpleaños de los próximos días", () => {
  it("lista hoy y los próximos 7 días, con la edad que cumplen", () => {
    const list = upcomingBirthdays(
      [
        candidate("hoy", "1941-12-09", "Ramírez", "Elena"),
        candidate("en-7", "1936-12-16", "Benítez", "Héctor"),
        candidate("en-8", "1940-12-17"),
        candidate("ayer", "1945-12-08"),
      ],
      "2026-12-09",
    );
    expect(list).toEqual([
      expect.objectContaining({ residentId: "hoy", daysUntil: 0, turning: 85, date: "2026-12-09" }),
      expect.objectContaining({
        residentId: "en-7",
        daysUntil: 7,
        turning: 90,
        date: "2026-12-16",
      }),
    ]);
  });

  it("ordena por cercanía y después por apellido", () => {
    const list = upcomingBirthdays(
      [
        candidate("c", "1950-12-11", "Zapata"),
        candidate("a", "1950-12-11", "Acosta"),
        candidate("b", "1950-12-10", "Medina"),
      ],
      "2026-12-09",
    );
    expect(list.map((item) => item.residentId)).toEqual(["b", "a", "c"]);
  });

  it("cruza el año nuevo con la edad del año siguiente", () => {
    const list = upcomingBirthdays([candidate("enero", "1940-01-02")], "2026-12-28");
    expect(list).toEqual([
      expect.objectContaining({ date: "2027-01-02", daysUntil: 5, turning: 87 }),
    ]);
    expect(birthdayMonthDays("2026-12-28")).toEqual([
      "12-28",
      "12-29",
      "12-30",
      "12-31",
      "01-01",
      "01-02",
      "01-03",
      "01-04",
    ]);
  });

  it("descarta fechas inválidas y quien todavía no nació", () => {
    expect(upcomingBirthdays([candidate("x", "no-es-fecha")], "2026-12-09")).toEqual([]);
    expect(upcomingBirthdays([candidate("x", "2026-12-10")], "2026-12-09")).toEqual([]);
    expect(upcomingBirthdays([candidate("x", "1950-12-10")], "09/12/2026")).toEqual([]);
    expect(birthdayMonthDays("09/12/2026")).toEqual([]);
    expect(birthdayInYear("sin fecha", 2026)).toBeNull();
  });
});

describe("29 de febrero", () => {
  it("sabe qué años son bisiestos", () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it("en un año no bisiesto se festeja el 28 de febrero", () => {
    expect(birthdayInYear("1940-02-29", 2027)).toBe("2027-02-28");
    expect(birthdayInYear("1940-02-29", 2028)).toBe("2028-02-29");
    const list = upcomingBirthdays([candidate("bisiesto", "1940-02-29")], "2027-02-28");
    expect(list).toEqual([
      expect.objectContaining({ date: "2027-02-28", daysUntil: 0, turning: 87 }),
    ]);
    // La base tiene que buscar también a los nacidos el 29.
    expect(birthdayMonthDays("2027-02-25")).toContain("02-29");
  });

  it("en un año bisiesto, el 29; y no aparece dos veces", () => {
    const list = upcomingBirthdays([candidate("bisiesto", "1940-02-29")], "2028-02-27");
    expect(list).toEqual([
      expect.objectContaining({ date: "2028-02-29", daysUntil: 2, turning: 88 }),
    ]);
    const days = birthdayMonthDays("2028-02-27");
    expect(days.filter((day) => day === "02-29")).toHaveLength(1);
  });
});

describe("con la zona horaria de la sede", () => {
  it("«hoy» es la fecha de la sede, no la del servidor", () => {
    // 01:30 del 10/12 en UTC = 22:30 del 09/12 en Buenos Aires.
    const now = new Date("2026-12-10T01:30:00Z");
    expect(localToday(now, "UTC")).toBe("2026-12-10");
    const today = localToday(now, "America/Argentina/Buenos_Aires");
    expect(today).toBe("2026-12-09");
    const list = upcomingBirthdays([candidate("hoy", "1941-12-09")], today);
    expect(list[0]).toMatchObject({ daysUntil: 0, turning: 85 });
    // Con la fecha del servidor ya habría pasado.
    expect(upcomingBirthdays([candidate("hoy", "1941-12-09")], localToday(now, "UTC"))).toEqual([]);
  });

  it("dice cuándo: hoy, mañana o el día de la semana", () => {
    expect(birthdayWhen({ date: "2026-12-09", daysUntil: 0 })).toBe("Hoy");
    expect(birthdayWhen({ date: "2026-12-10", daysUntil: 1 })).toBe("Mañana");
    expect(birthdayWhen({ date: "2026-12-12", daysUntil: 3 })).toBe("sábado 12/12");
    expect(birthdayWhen({ date: "x", daysUntil: 3 })).toBe("x");
  });
});
