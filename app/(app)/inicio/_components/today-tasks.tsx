import type { Route } from "next";
import Link from "next/link";

import { Card, CardHeader } from "@/components/ui/card";
import { countRequests } from "@/features/admission-requests/queries";
import { countOpenAlerts, listOpenAlerts } from "@/features/alerts/queries";
import { ALERT_RULE_LABELS } from "@/features/alerts/rules";
import { listEmergencies, upcomingControls } from "@/features/care/queries";
import { canDeliverAt } from "@/features/handover/rules";
import { countMyTasks, listMyTasks } from "@/features/tasks/queries";
import { fullName } from "@/features/residents/format";
import { inTenant } from "@/lib/actions";
import { formatDateKey, formatWhen } from "@/lib/time/format";

import { duration } from "./format";
import type { HomeContext } from "./home-context";
import { TaskList, type TaskItem } from "./task-list";

/** Controles vencidos que se listan; del resto se dice cuántos hay. */
const OVERDUE_SHOWN = 5;
/** Alertas abiertas que se listan; del resto se dice cuántas hay. */
const ALERTS_SHOWN = 5;
/** Tareas pendientes que se listan; del resto se dice cuántas hay. */
const TASKS_SHOWN = 5;

/** "a", "a y b", "a, b y c". */
function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;
}

/**
 * Qué puede pedirle acción hoy a esta persona, según su rol y las secciones
 * visibles (docs/decisions/0023 y 0028). Vacío: el bloque no se muestra.
 */
export function taskSources(home: HomeContext): string[] {
  const { permissions, specialty, canHandover } = home;
  return [
    permissions.has("emergencies.manage") ? "emergencias en curso" : null,
    permissions.has("care.manage") ? "alertas del cuidado" : null,
    permissions.has("tasks.complete") ? "tus tareas" : null,
    canHandover ? "la entrega del turno" : null,
    permissions.has("care.read")
      ? specialty
        ? `controles vencidos de ${specialty.name}`
        : "controles vencidos"
      : null,
    permissions.has("admission_requests.manage") ? "solicitudes de ingreso nuevas" : null,
  ].filter((part): part is string => part !== null);
}

/**
 * "Tareas del turno": lo que pide acción hoy, arriba de todo (auditoría,
 * U1): emergencias en curso, las alertas del cuidado abiertas (0034), las
 * tareas propias o del rol que tocan ahora (0036), la entrega del turno si
 * está visible, los controles vencidos (los del Profesional, de su
 * especialidad) y las solicitudes de ingreso sin revisar.
 */
export async function TodayTasks({ home }: { home: HomeContext }) {
  const { context, permissions, site, today, now, current, specialty, canHandover } = home;
  const mine = {
    siteId: site.id,
    userId: context.user.id,
    roleId: context.membership.roleId,
    today,
    current: current ? { shiftId: current.shift.id, shiftDate: current.shiftDate } : null,
  };
  const { emergencies, alerts, alertCount, tasks, taskCount, requests, overdue } = await inTenant(
    context,
    async (tx) => {
      // Las tareas de la persona o de su rol que tocan ahora (B4, 0036).
      const tasks = permissions.has("tasks.complete")
        ? await listMyTasks(tx, { ...mine, limit: TASKS_SHOWN })
        : [];
      // Las alertas por reglas (A4, 0034) las reciben quienes gestionan el cuidado.
      const alerts = permissions.has("care.manage")
        ? await listOpenAlerts(tx, { siteId: site.id, limit: ALERTS_SHOWN })
        : [];
      return {
        emergencies: permissions.has("emergencies.manage")
          ? (await listEmergencies(tx, { siteId: site.id, limit: 10 })).filter(
              (item) => item.status === "open",
            )
          : [],
        alerts,
        tasks,
        taskCount: tasks.length === TASKS_SHOWN ? await countMyTasks(tx, mine) : tasks.length,
        alertCount:
          alerts.length === ALERTS_SHOWN ? await countOpenAlerts(tx, site.id) : alerts.length,
        requests: permissions.has("admission_requests.manage")
          ? await countRequests(tx, site.id)
          : null,
        overdue: permissions.has("care.read")
          ? (
              await upcomingControls(tx, { siteId: site.id, today, specialtyId: specialty?.id })
            ).filter((item) => item.nextControlOn < today)
          : [],
      };
    },
  );

  const items: TaskItem[] = [
    ...emergencies.map((item) => ({
      key: item.id,
      href: `/emergencias/${item.id}` as Route,
      title: (
        <b className="font-semibold">
          Emergencia en curso ·{" "}
          {fullName({ firstName: item.residentFirstName, lastName: item.residentLastName })}
        </b>
      ),
      meta: `Desde ${formatWhen(item.startedAt, now, site.timezone)}`,
      urgent: true,
    })),
    ...alerts.map((item) => ({
      key: item.id,
      href: `/pacientes/${item.residentId}/controles#alertas` as Route,
      title: (
        <>
          <b className="font-semibold">{ALERT_RULE_LABELS[item.rule]}</b> ·{" "}
          {fullName({ firstName: item.firstName, lastName: item.lastName })}
        </>
      ),
      meta: `Alerta abierta desde ${formatWhen(item.createdAt, now, site.timezone)}`,
      urgent: true,
    })),
    ...tasks.map((item) => ({
      key: item.id,
      href: `/pacientes/${item.residentId}?tab=tareas#tareas` as Route,
      title: (
        <>
          <b className="font-semibold">{item.title}</b> ·{" "}
          {fullName({ firstName: item.firstName, lastName: item.lastName })}
        </>
      ),
      meta: item.shiftName ? `Tarea del turno ${item.shiftName}` : "Tarea de hoy",
    })),
    ...(canHandover && current && canDeliverAt(current, now)
      ? [
          {
            key: "traspaso",
            href: "/turno" as Route,
            title: <b className="font-semibold">Entregar el turno</b>,
            meta: "Revisá el resumen y entregáselo al turno que entra.",
          },
        ]
      : []),
    ...(requests && requests.nuevas > 0
      ? [
          {
            key: "solicitudes",
            href: "/solicitudes" as Route,
            title: (
              <b className="font-semibold">
                {requests.nuevas === 1
                  ? "1 solicitud de ingreso nueva"
                  : `${requests.nuevas} solicitudes de ingreso nuevas`}
              </b>
            ),
            meta: `Sin revisar · ${requests.abiertas} abierta${requests.abiertas === 1 ? "" : "s"} en total`,
          },
        ]
      : []),
    ...overdue.slice(0, OVERDUE_SHOWN).map((item) => ({
      key: item.encounterId,
      href: `/pacientes/${item.residentId}?tab=evoluciones` as Route,
      title: (
        <>
          <b className="font-semibold">Control vencido</b> ·{" "}
          {fullName({ firstName: item.residentFirstName, lastName: item.residentLastName })}
        </>
      ),
      meta: `${item.specialtyName} · era para el ${formatDateKey(item.nextControlOn).slice(0, 5)}`,
    })),
  ];
  const hidden = Math.max(overdue.length - OVERDUE_SHOWN, 0);
  const hiddenAlerts = Math.max(alertCount - alerts.length, 0);
  const hiddenTasks = Math.max(taskCount - tasks.length, 0);
  const total = items.length + hidden + hiddenAlerts + hiddenTasks;
  const more = [
    hiddenAlerts > 0
      ? hiddenAlerts === 1
        ? "1 alerta abierta más"
        : `${hiddenAlerts} alertas abiertas más`
      : null,
    hiddenTasks > 0 ? (hiddenTasks === 1 ? "1 tarea más" : `${hiddenTasks} tareas más`) : null,
    hidden > 0
      ? hidden === 1
        ? "1 control vencido más"
        : `${hidden} controles vencidos más`
      : null,
  ].filter((part): part is string => part !== null);

  const handoverAction =
    canHandover && current ? (
      <Link
        href="/turno"
        className="shrink-0 text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
      >
        {canDeliverAt(current, now)
          ? "Entregar turno"
          : `Entrega en ${duration(current.endsAt.getTime() - now.getTime())}`}
      </Link>
    ) : total > 0 ? (
      <span className="flex min-w-7 items-center justify-center rounded-full bg-secondary px-2 py-0.5 text-sm font-semibold text-secondary-foreground tabular-nums">
        {total}
        <span className="sr-only"> para hacer</span>
      </span>
    ) : null;

  return (
    <Card aria-labelledby="tareas" className="overflow-hidden">
      <CardHeader
        id="tareas"
        title="Tareas del turno"
        description={`Lo que pide acción hoy: ${joinList(taskSources(home))}.`}
        action={handoverAction}
      />
      <TaskList items={items} more={more.length > 0 ? `Y ${joinList(more)}.` : undefined} />
    </Card>
  );
}
