import { and, eq, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import {
  lastWeekSummaries,
  pendingRoundReminders,
  type Recipient,
  type RoundReminder,
  type WeekSummaryReminder,
} from "@/features/care/reminders";
import { createNotifications } from "@/features/notifications/service";
import type { Database } from "@/lib/db/client";
import { withSystemTenant } from "@/lib/db/tenant";
import { deliverEmail } from "@/lib/email/senders";
import { roundReminderEmail, weekSummaryEmail, weekSummaryLabel } from "@/lib/email/templates";
import type { EmailMessage, EmailSender } from "@/lib/email/types";
import { formatDateKey } from "@/lib/time/format";

/*
 * Recordatorios de la ronda de evoluciones (D13 del roadmap), programados en
 * hora de Argentina (worker/index.ts):
 * - jueves 10:00: a cada Profesional al que le faltan evoluciones de la
 *   semana, un aviso en la app y un email;
 * - lunes 9:00: a Master y Administración, el resumen de la semana anterior.
 *
 * Idempotentes: cada recordatorio es una fila de weekly_reminders con clave
 * única (residencia, persona, tipo, semana). El aviso se crea en la misma
 * transacción que la fila; el email se manda después, una sola vez, y queda
 * marcado. Si el envío falla, la fila sigue pendiente y el reintento del
 * trabajo manda solo ese email. Ni avisos ni emails llevan datos de
 * pacientes: cantidades y un enlace a la app.
 */

export type ReminderKind = "round_pending" | "week_summary";

export interface ReminderJobDeps {
  /** Conexión del worker: solo para listar las residencias. */
  workerDb: Database;
  /** Conexión con el rol de la app: el trabajo de cada residencia (withSystemTenant). */
  appDb: Database;
  sender: EmailSender;
  /** URL pública de la app (APP_URL), para el enlace de los emails. */
  appUrl: string;
  now?: Date;
}

export interface ReminderJobResult {
  organizations: number;
  /** Recordatorios nuevos (cada uno, un aviso en la app). */
  notified: number;
  emailed: number;
}

/** Residencias activas con el seguimiento del cuidado (función de 0031, solo del worker). */
async function careOrganizations(workerDb: Database): Promise<string[]> {
  const result = await workerDb.execute<{ organization_id: string }>(
    sql`select organization_id from app.organizations_with_module('care')`,
  );
  return result.rows.map((row) => row.organization_id);
}

interface Delivery {
  recipient: Recipient;
  kind: ReminderKind;
  weekStart: string;
  /** Solo cantidades y nombres de especialidades y profesionales. */
  payload: Record<string, unknown>;
  notification: { title: string; body: string };
  /** El email, con lo guardado en la fila (lo mismo que dijo el aviso). */
  email: (saved: Record<string, unknown>) => EmailMessage;
}

const keyOf = (organizationId: string, delivery: Delivery) =>
  and(
    eq(schema.weeklyReminders.organizationId, organizationId),
    eq(schema.weeklyReminders.recipientUserId, delivery.recipient.userId),
    eq(schema.weeklyReminders.kind, delivery.kind),
    eq(schema.weeklyReminders.weekStart, delivery.weekStart),
  );

/** Un recordatorio: el aviso (una vez) y el email (una vez). */
async function deliver(
  deps: ReminderJobDeps,
  organizationId: string,
  delivery: Delivery,
): Promise<{ notified: boolean; emailed: boolean }> {
  const notified = await withSystemTenant(deps.appDb, organizationId, async (tx) => {
    const inserted = await tx
      .insert(schema.weeklyReminders)
      .values({
        organizationId,
        recipientUserId: delivery.recipient.userId,
        kind: delivery.kind,
        weekStart: delivery.weekStart,
        payload: delivery.payload,
      })
      .onConflictDoNothing({
        target: [
          schema.weeklyReminders.organizationId,
          schema.weeklyReminders.recipientUserId,
          schema.weeklyReminders.kind,
          schema.weeklyReminders.weekStart,
        ],
      })
      .returning({ id: schema.weeklyReminders.id });
    // Ya se avisó esta semana (el trabajo se reintentó o corrió dos veces).
    if (inserted.length === 0) return false;
    await createNotifications(tx, organizationId, [
      {
        recipientUserId: delivery.recipient.userId,
        type: `care.${delivery.kind}`,
        title: delivery.notification.title,
        body: delivery.notification.body,
        link: "/evoluciones",
        dedupeKey: `care.${delivery.kind}:${organizationId}:${delivery.weekStart}:${delivery.recipient.userId}`,
      },
    ]);
    return true;
  });

  // FOR UPDATE: si dos trabajos corren a la vez, el segundo espera y ya no
  // encuentra el email pendiente.
  const emailed = await withSystemTenant(deps.appDb, organizationId, async (tx) => {
    const [pending] = await tx
      .select({ id: schema.weeklyReminders.id, payload: schema.weeklyReminders.payload })
      .from(schema.weeklyReminders)
      .where(
        and(keyOf(organizationId, delivery), eq(schema.weeklyReminders.emailStatus, "pending")),
      )
      .for("update");
    if (!pending) return false;
    // Con lo guardado en la fila: el email dice lo mismo que el aviso.
    const sent = await deliverEmail(deps.sender, delivery.email(pending.payload));
    await tx
      .update(schema.weeklyReminders)
      .set({ emailStatus: sent ? "sent" : "skipped" })
      .where(eq(schema.weeklyReminders.id, pending.id));
    return sent;
  });
  return { notified, emailed };
}

/**
 * Recorre las residencias y manda cada recordatorio. Si uno falla, sigue con
 * los demás y al final lanza el primer error, para que pg-boss reintente:
 * lo ya hecho no se repite.
 */
async function run(
  deps: ReminderJobDeps,
  collect: (organizationId: string, now: Date) => Promise<Delivery[]>,
): Promise<ReminderJobResult> {
  const now = deps.now ?? new Date();
  const result: ReminderJobResult = { organizations: 0, notified: 0, emailed: 0 };
  let firstError: unknown = null;
  for (const organizationId of await careOrganizations(deps.workerDb)) {
    result.organizations += 1;
    let deliveries: Delivery[];
    try {
      deliveries = await collect(organizationId, now);
    } catch (error) {
      firstError ??= error;
      continue;
    }
    for (const delivery of deliveries) {
      try {
        const done = await deliver(deps, organizationId, delivery);
        if (done.notified) result.notified += 1;
        if (done.emailed) result.emailed += 1;
      } catch (error) {
        firstError ??= error;
      }
    }
  }
  if (firstError) throw firstError;
  return result;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

const weekLabel = (weekStart: string) => `semana del lunes ${formatDateKey(weekStart).slice(0, 5)}`;

function roundDelivery(reminder: RoundReminder, appUrl: string): Delivery {
  const payload = {
    specialtyName: reminder.specialtyName,
    pending: reminder.pending,
    total: reminder.total,
  };
  return {
    recipient: reminder,
    kind: "round_pending",
    weekStart: reminder.weekStart,
    payload,
    notification: {
      title: `${plural(reminder.pending, "Te falta", "Te faltan")} ${reminder.pending} ${plural(
        reminder.pending,
        "evolución",
        "evoluciones",
      )} de esta semana`,
      body: `${reminder.specialtyName}: llevás ${reminder.total - reminder.pending} de ${reminder.total} pacientes. La semana cierra el domingo.`,
    },
    email: (saved) =>
      roundReminderEmail({
        to: reminder.email,
        name: reminder.name,
        ...(saved as typeof payload),
        url: new URL("/evoluciones", appUrl).toString(),
      }),
  };
}

function summaryDelivery(reminder: WeekSummaryReminder, appUrl: string): Delivery {
  const payload = {
    siteName: reminder.siteName,
    residents: reminder.residents,
    rows: reminder.rows,
  };
  const missing = reminder.rows.filter((row) => row.missing > 0);
  return {
    recipient: reminder,
    kind: "week_summary",
    weekStart: reminder.weekStart,
    payload,
    notification: {
      title: `Evoluciones de la ${weekLabel(reminder.weekStart)}`,
      body:
        missing.length === 0
          ? `Los ${reminder.residents} pacientes tuvieron la evolución de cada profesional.`
          : `Sin evolución: ${missing
              .map((row) => `${weekSummaryLabel(row)} ${row.missing}`)
              .join(
                ", ",
              )} (de ${reminder.residents} ${plural(reminder.residents, "paciente", "pacientes")}).`,
    },
    email: (saved) =>
      weekSummaryEmail({
        to: reminder.email,
        name: reminder.name,
        ...(saved as typeof payload),
        weekLabel: weekLabel(reminder.weekStart),
        url: new URL("/evoluciones", appUrl).toString(),
      }),
  };
}

/** Jueves 10:00: a cada Profesional al que le faltan evoluciones de la semana. */
export function sendRoundReminders(deps: ReminderJobDeps): Promise<ReminderJobResult> {
  return run(deps, async (organizationId, now) => {
    const reminders = await withSystemTenant(deps.appDb, organizationId, (tx) =>
      pendingRoundReminders(tx, now),
    );
    return reminders.map((reminder) => roundDelivery(reminder, deps.appUrl));
  });
}

/** Lunes 9:00: a Master y Administración, el resumen de la semana anterior. */
export function sendWeekSummaries(deps: ReminderJobDeps): Promise<ReminderJobResult> {
  return run(deps, async (organizationId, now) => {
    const reminders = await withSystemTenant(deps.appDb, organizationId, (tx) =>
      lastWeekSummaries(tx, now),
    );
    return reminders.map((reminder) => summaryDelivery(reminder, deps.appUrl));
  });
}
