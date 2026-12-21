import { ListChecks } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import type { AssigneeOptions, TaskRow } from "@/features/tasks/queries";
import { describeTask, isDueOn, nextDueOn, occurrenceFor } from "@/features/tasks/recurrence";
import { formatDateKey, formatTime } from "@/lib/time/format";

import { CancelTaskForm, CompleteTaskButton, TaskForm, UndoCompletionButton } from "./task-forms";

const NOTICES = {
  creada: "Tarea creada. Le aparece a quien la hace en «Tareas del turno».",
  hecha: "Tarea marcada como hecha.",
  cancelada: "Tarea cancelada.",
  deshecha: "Listo: la tarea vuelve a estar para hacer.",
} as const;

/** En qué está la tarea ahora: hecha, para hacer, o cuándo toca. */
function TaskStatus({
  task,
  today,
  current,
  timeZone,
  canUndo,
}: {
  task: TaskRow;
  today: string;
  current: { shiftId: string; shiftDate: string } | null;
  timeZone: string;
  /** Quien la marcó, o care.manage: si fue un error, la deshace (0038). */
  canUndo: boolean;
}) {
  const occurrence = occurrenceFor(task, today, current);
  if (occurrence && isDueOn(task, occurrence)) {
    if (task.lastDoneOn === occurrence) {
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Badge tone="success">Hecha</Badge>
          <span className="text-muted-foreground">
            por {task.lastDoneByName ?? "otra persona"}
            {task.lastDoneAt ? ` a las ${formatTime(task.lastDoneAt, timeZone)}` : ""}
          </span>
          {canUndo && task.lastDoneAt ? (
            <UndoCompletionButton
              taskId={task.id}
              title={task.title}
              mark={{ occurrenceOn: occurrence, completedAt: task.lastDoneAt.toISOString() }}
            />
          ) : null}
        </div>
      );
    }
    return <CompleteTaskButton taskId={task.id} title={task.title} />;
  }
  if (!occurrence) {
    return (
      <p className="text-sm text-muted-foreground">
        Se marca durante el turno {task.shiftName ?? "que tiene"}.
      </p>
    );
  }
  const next = nextDueOn(task, today);
  return (
    <p className="text-sm text-muted-foreground">
      {next ? `Toca el ${formatDateKey(next).slice(0, 5)}.` : "Ya no vuelve a tocar."}
    </p>
  );
}

/**
 * Pestaña "Tareas" (B4, docs/decisions/0036): las tareas vigentes del
 * paciente, marcarlas hechas, cancelarlas y crear una nueva.
 */
export function TasksTab({
  residentId,
  tasks,
  notice,
  today,
  current,
  timeZone,
  currentUserId,
  canManage,
  canCancelAny,
  form,
}: {
  residentId: string;
  tasks: TaskRow[];
  notice: string | null;
  today: string;
  current: { shiftId: string; shiftDate: string } | null;
  timeZone: string;
  currentUserId: string;
  /** tasks.manage: crear y cancelar las propias. */
  canManage: boolean;
  /** care.manage: cancelar las de otros y deshacer lo que marcó otra persona. */
  canCancelAny: boolean;
  /** Con tasks.manage y el paciente en cuidado: lo que pide el formulario; si no, null. */
  form: (AssigneeOptions & { shifts: { id: string; name: string }[] }) | null;
}) {
  return (
    <div className="flex flex-col gap-4">
      {notice && notice in NOTICES ? (
        <Notice tone="success">{NOTICES[notice as keyof typeof NOTICES]}</Notice>
      ) : null}
      <Card id="tareas" aria-labelledby="tareas-titulo" className="scroll-mt-20">
        <CardHeader
          id="tareas-titulo"
          title="Tareas"
          description="Lo que hay que hacerle, quién y cuándo. Se marcan hechas acá o desde Inicio."
        />
        {tasks.length === 0 ? (
          <EmptyState icon={ListChecks} title="No tiene tareas">
            {form
              ? "Creá la primera con el formulario de abajo."
              : "Cuando se cree una, aparece acá."}
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-col gap-1.5 px-5 py-3">
                <span className="text-[15px] font-semibold">{task.title}</span>
                {task.notes ? <p className="text-sm">{task.notes}</p> : null}
                <p className="text-[13px] text-muted-foreground">
                  {describeTask(task, task.shiftName)} · {task.assigneeName}
                </p>
                <TaskStatus
                  task={task}
                  today={today}
                  current={current}
                  timeZone={timeZone}
                  canUndo={task.lastDoneById === currentUserId || canCancelAny}
                />
                {canManage && (task.createdBy === currentUserId || canCancelAny) ? (
                  <details className="rounded-lg border">
                    <summary className="flex h-10 cursor-pointer items-center px-3 text-sm font-medium">
                      Cancelar la tarea
                    </summary>
                    <div className="p-3 pt-0">
                      <CancelTaskForm taskId={task.id} />
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {form ? (
        <Card id="nueva-tarea" aria-labelledby="nueva-tarea-titulo" className="scroll-mt-20">
          <CardHeader id="nueva-tarea-titulo" title="Nueva tarea" />
          <div className="px-5 pb-5">
            <TaskForm
              residentId={residentId}
              today={today}
              shifts={form.shifts}
              people={form.people}
              roles={form.roles}
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
