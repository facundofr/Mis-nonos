import "server-only";

import {
  monthRecordsWindow,
  monthSessions,
  type Month,
  type MonthSession,
} from "@/features/attendance/history";
import { recordsBetween } from "@/features/attendance/queries";
import { inTenant } from "@/lib/actions";
import type { AppContext } from "@/lib/auth/session";

export interface MonthSessions {
  sessions: MonthSession[];
  /** Estadías por día (AAAA-MM-DD). */
  byDay: Map<string, MonthSession[]>;
}

/**
 * Las estadías que empiezan en el mes. Se leen 36 h de más a cada lado para
 * no cortar una guardia que cruza el cambio de mes.
 */
export async function loadMonthSessions(
  context: AppContext,
  options: { siteId: string; timeZone: string; month: Month; now: Date; userId?: string },
): Promise<MonthSessions> {
  const window = monthRecordsWindow(options.month, options.timeZone, options.now);
  const records = await inTenant(context, (tx) =>
    recordsBetween(tx, { siteId: options.siteId, ...window, userId: options.userId }),
  );
  const sessions = monthSessions(records, options);
  const byDay = new Map<string, MonthSession[]>();
  for (const session of sessions) {
    byDay.set(session.day, [...(byDay.get(session.day) ?? []), session]);
  }
  return { sessions, byDay };
}
