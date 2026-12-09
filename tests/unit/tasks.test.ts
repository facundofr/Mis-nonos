import { describe, expect, it } from "vitest";

import {
  describeTask,
  isDueOn,
  nextDueOn,
  occurrenceFor,
  RECURRENCE_LABELS,
  weekdayOf,
} from "@/features/tasks/recurrence";
import { cancelTaskSchema, taskSchema } from "@/features/tasks/schemas";

// Tareas con responsable (B4, docs/decisions/0036). Datos ficticios.

const USER = "0193a1b2-0000-7000-8000-000000000001";
const ROLE = "0193a1b2-0000-7000-8000-000000000002";
const SHIFT = "0193a1b2-0000-7000-8000-000000000003";

describe("repetición", () => {
  it("día de la semana sin depender de la zona horaria", () => {
    // Miércoles 09/12/2026, domingo 13/12/2026.
    expect(weekdayOf("2026-12-09")).toBe(3);
    expect(weekdayOf("2026-12-13")).toBe(0);
  });

  it("una vez: solo ese día", () => {
    const task = { recurrence: "once" as const, startsOn: "2026-12-10" };
    expect(isDueOn(task, "2026-12-09")).toBe(false);
    expect(isDueOn(task, "2026-12-10")).toBe(true);
    expect(isDueOn(task, "2026-12-11")).toBe(false);
  });

  it("diaria: desde el día en que empieza", () => {
    const task = { recurrence: "daily" as const, startsOn: "2026-12-10" };
    expect(isDueOn(task, "2026-12-09")).toBe(false);
    expect(isDueOn(task, "2026-12-10")).toBe(true);
    expect(isDueOn(task, "2027-03-01")).toBe(true);
  });

  it("semanal: el mismo día de la semana, desde que empieza (también cruzando el año)", () => {
    const task = { recurrence: "weekly" as const, startsOn: "2026-12-09" };
    expect(isDueOn(task, "2026-12-09")).toBe(true);
    expect(isDueOn(task, "2026-12-10")).toBe(false);
    expect(isDueOn(task, "2026-12-16")).toBe(true);
    expect(isDueOn(task, "2026-12-02")).toBe(false);
    expect(isDueOn(task, "2027-01-06")).toBe(true);
  });

  it("la próxima vez que toca", () => {
    expect(nextDueOn({ recurrence: "weekly", startsOn: "2026-12-09" }, "2026-12-10")).toBe(
      "2026-12-16",
    );
    expect(nextDueOn({ recurrence: "weekly", startsOn: "2026-12-16" }, "2026-12-10")).toBe(
      "2026-12-16",
    );
    expect(nextDueOn({ recurrence: "daily", startsOn: "2026-12-01" }, "2026-12-10")).toBe(
      "2026-12-10",
    );
    expect(nextDueOn({ recurrence: "once", startsOn: "2026-12-12" }, "2026-12-10")).toBe(
      "2026-12-12",
    );
    expect(nextDueOn({ recurrence: "once", startsOn: "2026-12-01" }, "2026-12-10")).toBeNull();
  });
});

describe("a qué fecha cuenta", () => {
  it("sin turno, hoy; con turno, la fecha en que empezó el turno en curso", () => {
    expect(occurrenceFor({ shiftId: null }, "2026-12-10", null)).toBe("2026-12-10");
    // A las 3 de la mañana del 10, el turno noche empezó el 9.
    expect(
      occurrenceFor({ shiftId: SHIFT }, "2026-12-10", { shiftId: SHIFT, shiftDate: "2026-12-09" }),
    ).toBe("2026-12-09");
  });

  it("una tarea de otro turno no se puede marcar ahora", () => {
    expect(
      occurrenceFor({ shiftId: SHIFT }, "2026-12-10", { shiftId: USER, shiftDate: "2026-12-10" }),
    ).toBeNull();
    expect(occurrenceFor({ shiftId: SHIFT }, "2026-12-10", null)).toBeNull();
  });
});

describe("textos", () => {
  it("describen cuándo toca", () => {
    expect(describeTask({ recurrence: "daily", startsOn: "2026-12-09" }, "Mañana")).toBe(
      "Todos los días · Mañana",
    );
    expect(describeTask({ recurrence: "weekly", startsOn: "2026-12-09" }, null)).toBe(
      "Los miércoles",
    );
    expect(describeTask({ recurrence: "weekly", startsOn: "2026-12-13" }, null)).toBe(
      "Los domingos",
    );
    expect(describeTask({ recurrence: "once", startsOn: "2026-12-12" }, null)).toBe(
      "Solo el 12/12/2026",
    );
    expect(Object.keys(RECURRENCE_LABELS)).toEqual(["once", "daily", "weekly"]);
  });
});

describe("formulario", () => {
  const base = {
    title: "  Cambiar de posición  ",
    notes: "",
    recurrence: "daily",
    startsOn: "2026-12-10",
    shiftId: "",
    assignee: `role:${ROLE}`,
  };

  it("acepta un rol o una persona como responsable y el turno opcional", () => {
    expect(taskSchema.parse(base)).toEqual({
      title: "Cambiar de posición",
      notes: null,
      recurrence: "daily",
      startsOn: "2026-12-10",
      shiftId: null,
      assigneeUserId: null,
      assigneeRoleId: ROLE,
    });
    expect(
      taskSchema.parse({ ...base, assignee: `user:${USER}`, shiftId: SHIFT, notes: "Con cuidado" }),
    ).toMatchObject({
      assigneeUserId: USER,
      assigneeRoleId: null,
      shiftId: SHIFT,
      notes: "Con cuidado",
    });
  });

  it("pide qué hacer, cada cuánto, la fecha y quién; rechaza valores inventados", () => {
    const errors = (values: Record<string, unknown>) =>
      taskSchema.safeParse(values).error?.issues.map((issue) => issue.path.join("."));
    expect(errors({ ...base, title: " " })).toEqual(["title"]);
    expect(errors({ ...base, recurrence: "monthly" })).toEqual(["recurrence"]);
    expect(errors({ ...base, startsOn: "10/12/2026" })).toEqual(["startsOn"]);
    expect(errors({ ...base, assignee: "" })).toEqual(["assignee"]);
    expect(errors({ ...base, assignee: "team:x" })).toEqual(["assignee"]);
    expect(errors({ ...base, shiftId: "noche" })).toEqual(["shiftId"]);
    expect(errors({ ...base, title: "x".repeat(121) })).toEqual(["title"]);
  });

  it("cancelar pide el motivo", () => {
    expect(cancelTaskSchema.safeParse({ cancelReason: "  " }).success).toBe(false);
    expect(cancelTaskSchema.parse({ cancelReason: " Ya no hace falta " })).toEqual({
      cancelReason: "Ya no hace falta",
    });
  });
});
