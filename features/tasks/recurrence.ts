import type { TaskRecurrence } from "@/db/schema/tasks";

/*
 * Repetición de las tareas (B4 del roadmap, docs/decisions/0036). Puro:
 * qué día toca una tarea y a qué fecha cuenta lo hecho. Las fechas son
 * AAAA-MM-DD en la hora de la sede.
 */

export const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  once: "Una vez",
  daily: "Todos los días",
  weekly: "Una vez por semana",
};

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Día de la semana de una fecha (0 = domingo), sin depender de la zona horaria. */
export function weekdayOf(dateKey: string): number {
  return new Date(`${dateKey}T12:00:00Z`).getUTCDay();
}

export interface RecurringTask {
  recurrence: TaskRecurrence;
  startsOn: string;
}

/** ¿La tarea toca ese día? */
export function isDueOn(task: RecurringTask, dateKey: string): boolean {
  if (dateKey < task.startsOn) return false;
  if (task.recurrence === "once") return dateKey === task.startsOn;
  if (task.recurrence === "daily") return true;
  return weekdayOf(dateKey) === weekdayOf(task.startsOn);
}

/**
 * A qué fecha cuenta hacerla ahora. Una tarea con turno cuenta a la fecha
 * en que empezó el turno (la del turno noche que arrancó ayer a las 22 es
 * la de ayer); sin turno, a la de hoy. Null si la tarea es de otro turno
 * que el que está en curso: no se puede marcar.
 */
export function occurrenceFor(
  task: { shiftId: string | null },
  today: string,
  current: { shiftId: string; shiftDate: string } | null,
): string | null {
  if (!task.shiftId) return today;
  if (current && current.shiftId === task.shiftId) return current.shiftDate;
  return null;
}

/** «Todos los días · Turno mañana», «Los martes», «Solo el 12/12». */
export function describeTask(task: RecurringTask, shiftName: string | null): string {
  const [year, month, day] = task.startsOn.split("-");
  const when =
    task.recurrence === "once"
      ? `Solo el ${day}/${month}/${year}`
      : task.recurrence === "daily"
        ? "Todos los días"
        : `Los ${WEEKDAYS[weekdayOf(task.startsOn)]}${weekdayOf(task.startsOn) === 0 || weekdayOf(task.startsOn) === 6 ? "s" : ""}`;
  return shiftName ? `${when} · ${shiftName}` : when;
}

/** La próxima fecha (desde `from`, inclusive) en que toca, o null si ya no toca más. */
export function nextDueOn(task: RecurringTask, from: string): string | null {
  const start = from < task.startsOn ? task.startsOn : from;
  if (task.recurrence === "once") return start === task.startsOn ? start : null;
  if (task.recurrence === "daily") return start;
  const date = new Date(`${start}T12:00:00Z`);
  const shift = (weekdayOf(task.startsOn) - date.getUTCDay() + 7) % 7;
  date.setUTCDate(date.getUTCDate() + shift);
  return date.toISOString().slice(0, 10);
}
