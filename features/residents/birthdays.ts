import { addDays, localDateKey, toLocal } from "@/lib/time/zoned";

/*
 * Cumpleaños de los pacientes en Inicio (D15 del roadmap): los que cumplen
 * hoy y en los próximos días, con la edad que cumplen. "Hoy" es la fecha de
 * la sede, no la del servidor. Puro: lo usan la consulta, Inicio y las
 * pruebas.
 *
 * Nacidos un 29 de febrero: en los años que no son bisiestos se festeja el
 * 28 de febrero (último día del mes, como cuenta los plazos el Código Civil
 * y Comercial, art. 6).
 */

/** Días que mira Inicio además de hoy. */
export const BIRTHDAY_WINDOW_DAYS = 7;

export interface BirthdayCandidate {
  id: string;
  firstName: string;
  lastName: string;
  /** AAAA-MM-DD. */
  birthDate: string;
  roomLabel: string | null;
}

export interface UpcomingBirthday {
  residentId: string;
  firstName: string;
  lastName: string;
  roomLabel: string | null;
  /** El día en que se festeja este año (AAAA-MM-DD). */
  date: string;
  /** 0 = hoy. */
  daysUntil: number;
  /** La edad que cumple ese día. */
  turning: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(value: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** El día (AAAA-MM-DD) en que se festeja un cumpleaños en un año dado. */
export function birthdayInYear(birthDate: string, year: number): string | null {
  const birth = parts(birthDate);
  if (!birth) return null;
  const day = birth.month === 2 && birth.day === 29 && !isLeapYear(year) ? 28 : birth.day;
  return localDateKey({ year, month: birth.month, day });
}

/**
 * Los días de nacimiento ("MM-DD") que se festejan entre `today` y `today +
 * days`: para filtrar en la base sin traer a todos los pacientes. Si el 28/2
 * de un año no bisiesto entra en el rango, suma el "02-29".
 */
export function birthdayMonthDays(today: string, days = BIRTHDAY_WINDOW_DAYS): string[] {
  const start = parts(today);
  if (!start) return [];
  const result = new Set<string>();
  for (let offset = 0; offset <= days; offset += 1) {
    const date = addDays(start, offset);
    const key = localDateKey(date).slice(5);
    result.add(key);
    if (key === "02-28" && !isLeapYear(date.year)) result.add("02-29");
  }
  return [...result];
}

/**
 * Quiénes cumplen años entre `today` y `today + days`, del más cercano al más
 * lejano (y por apellido). Un rango que cruza el año nuevo cuenta la edad del
 * año siguiente.
 */
export function upcomingBirthdays(
  candidates: readonly BirthdayCandidate[],
  today: string,
  days = BIRTHDAY_WINDOW_DAYS,
): UpcomingBirthday[] {
  const start = parts(today);
  if (!start) return [];
  const result: UpcomingBirthday[] = [];
  for (const candidate of candidates) {
    const birth = parts(candidate.birthDate);
    if (!birth) continue;
    for (let offset = 0; offset <= days; offset += 1) {
      const date = addDays(start, offset);
      const key = localDateKey(date);
      if (birthdayInYear(candidate.birthDate, date.year) !== key) continue;
      const turning = date.year - birth.year;
      if (turning > 0) {
        result.push({
          residentId: candidate.id,
          firstName: candidate.firstName,
          lastName: candidate.lastName,
          roomLabel: candidate.roomLabel,
          date: key,
          daysUntil: offset,
          turning,
        });
      }
      break;
    }
  }
  return result.sort(
    (a, b) =>
      a.daysUntil - b.daysUntil ||
      a.lastName.localeCompare(b.lastName, "es") ||
      a.firstName.localeCompare(b.firstName, "es"),
  );
}

/** La fecha de hoy en la zona de la sede (AAAA-MM-DD). */
export function localToday(now: Date, timeZone: string): string {
  return localDateKey(toLocal(now, timeZone));
}

const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" });

/** "Hoy", "Mañana" o "sábado 12/12". */
export function birthdayWhen(birthday: Pick<UpcomingBirthday, "date" | "daysUntil">): string {
  if (birthday.daysUntil === 0) return "Hoy";
  if (birthday.daysUntil === 1) return "Mañana";
  const date = parts(birthday.date);
  if (!date) return birthday.date;
  const name = weekday.format(new Date(Date.UTC(date.year, date.month - 1, date.day)));
  return `${name} ${String(date.day).padStart(2, "0")}/${String(date.month).padStart(2, "0")}`;
}
