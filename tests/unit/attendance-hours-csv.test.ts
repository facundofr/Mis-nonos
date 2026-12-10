import { describe, expect, it } from "vitest";

import {
  formatDuration,
  monthSessions,
  summarizeByPerson,
  type AttendanceRecord,
} from "@/features/attendance/history";
import { buildHoursCsv, csvDate, csvHours, csvText } from "@/features/attendance/hours-export";

// Horas del mes en CSV para Excel (B3 del roadmap). Datos ficticios.

const TZ = "America/Argentina/Buenos_Aires";
const at = (iso: string) => new Date(`${iso}-03:00`);
const rec = (
  userId: string,
  name: string,
  kind: "in" | "out",
  iso: string,
): AttendanceRecord & { name: string } => ({ userId, name, kind, occurredAt: at(iso) });

const NOVEMBER = { year: 2026, month: 11 };
const now = at("2026-12-09T12:00:00");
const records = [
  // Una del 31/10 a la noche: es de octubre (el día de la entrada).
  rec("ana", "Ana Prueba", "in", "2026-10-31T23:00:00"),
  rec("ana", "Ana Prueba", "out", "2026-11-01T07:00:00"),
  rec("marta", "Marta Gómez", "in", "2026-11-03T06:00:00"),
  rec("marta", "Marta Gómez", "out", "2026-11-03T14:00:00"),
  rec("marta", "Marta Gómez", "in", "2026-11-03T20:00:00"),
  rec("marta", "Marta Gómez", "out", "2026-11-03T22:00:00"),
  // Guardia que cruza el cambio de mes: cuenta el 30/11.
  rec("marta", "Marta Gómez", "in", "2026-11-30T22:00:00"),
  rec("marta", "Marta Gómez", "out", "2026-12-01T10:00:00"),
  rec("jorge", "Jorge Suárez", "in", "2026-11-03T14:00:00"),
  rec("jorge", "Jorge Suárez", "out", "2026-11-03T22:20:00"),
  // Entrada sin salida: no suma horas.
  rec("jorge", "Jorge Suárez", "in", "2026-11-10T08:00:00"),
  rec("jorge", "Jorge Suárez", "in", "2026-11-12T08:00:00"),
  rec("jorge", "Jorge Suárez", "out", "2026-11-12T16:00:00"),
];

describe("horas por persona del mes (la cuenta del historial)", () => {
  const people = summarizeByPerson(monthSessions(records, { month: NOVEMBER, timeZone: TZ, now }));

  it("ordena por nombre y deja afuera lo que empezó en otro mes", () => {
    expect(people.map((person) => person.name)).toEqual(["Jorge Suárez", "Marta Gómez"]);
  });

  it("suma las horas, los días y las estadías sin cerrar", () => {
    const [jorge, marta] = people;
    expect(formatDuration(marta!.ms)).toBe("22 h");
    expect(marta!.days).toBe(2);
    expect(marta!.msByDay.get("2026-11-03")).toBe(10 * 3600_000);
    expect(marta!.msByDay.get("2026-11-30")).toBe(12 * 3600_000);
    expect(formatDuration(jorge!.ms)).toBe("16 h 20 min");
    expect(jorge!.days).toBe(3);
    expect(jorge!.gaps).toBe(1);
    expect(jorge!.msByDay.get("2026-11-10")).toBe(0);
  });
});

describe("CSV para Excel", () => {
  it("fechas dd/mm/aaaa y horas con coma decimal, redondeadas a minutos", () => {
    expect(csvDate("2026-11-03")).toBe("03/11/2026");
    expect(csvHours(8 * 3600_000 + 30 * 60_000)).toBe("8,50");
    expect(csvHours(8 * 3600_000 + 20 * 60_000)).toBe("8,33");
    expect(csvHours(0)).toBe("0,00");
    // 7 h 59 min 40 s: el historial dice "8 h" y el CSV, 8,00.
    expect(csvHours(8 * 3600_000 - 20_000)).toBe("8,00");
    expect(formatDuration(8 * 3600_000 - 20_000)).toBe("8 h");
  });

  it("los nombres no rompen las columnas ni se toman como fórmulas", () => {
    expect(csvText("Marta Gómez")).toBe("Marta Gómez");
    expect(csvText('Ana "Anita" Pérez')).toBe('"Ana ""Anita"" Pérez"');
    expect(csvText("Ruiz; Elena")).toBe('"Ruiz; Elena"');
    expect(csvText("=SUMA(A1:A9)")).toBe("'=SUMA(A1:A9)");
    expect(csvText("+54 11")).toBe("'+54 11");
    expect(csvText("@hola")).toBe("'@hola");
  });

  it("BOM, separador «;», un día por columna y los totales del historial", () => {
    const people = summarizeByPerson(
      monthSessions(records, { month: NOVEMBER, timeZone: TZ, now }),
    );
    const csv = buildHoursCsv(NOVEMBER, people);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    const [header, jorge, marta] = lines.map((line) => line.split(";"));
    expect(header).toHaveLength(1 + 30 + 3);
    expect(header!.slice(0, 2)).toEqual(["Persona", "01/11/2026"]);
    expect(header!.slice(-4)).toEqual(["30/11/2026", "Total horas", "Días", "Sin cerrar"]);
    const column = (date: string) => header!.indexOf(date);
    expect(marta![0]).toBe("Marta Gómez");
    expect(marta![column("03/11/2026")]).toBe("10,00");
    expect(marta![column("30/11/2026")]).toBe("12,00");
    expect(marta![column("04/11/2026")]).toBe("");
    expect(marta!.slice(-3)).toEqual(["22,00", "2", "0"]);
    expect(jorge![column("10/11/2026")]).toBe("0,00");
    expect(jorge!.slice(-3)).toEqual(["16,33", "3", "1"]);
  });

  it("un mes sin fichajes trae solo el encabezado", () => {
    const csv = buildHoursCsv({ year: 2026, month: 2 }, []);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.split(";")).toHaveLength(1 + 28 + 3);
  });
});
