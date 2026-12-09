"use client";

import { useActionState } from "react";

import { Field, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import { Input } from "@/components/ui/input";
import { RequestIdField } from "@/components/ui/request-id-field";
import type { FormState } from "@/lib/forms";

import { cancelTaskAction, completeTaskAction, createTaskAction } from "./task-actions";

// TASK_TITLE_MAX_LENGTH y TASK_NOTES_MAX_LENGTH (db/schema/tasks.ts): no se
// importan para no sumar el esquema al cliente.
const TITLE_MAX_LENGTH = 120;
const NOTES_MAX_LENGTH = 500;

export function TaskForm({
  residentId,
  today,
  shifts,
  people,
  roles,
}: {
  residentId: string;
  today: string;
  shifts: { id: string; name: string }[];
  people: { userId: string; name: string; roleName: string }[];
  roles: { roleId: string; name: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(
    createTaskAction.bind(null, residentId),
    null,
  );
  const value = (key: string, fallback = "") => state?.values?.[key] ?? fallback;
  const error = (key: string) => state?.fieldErrors?.[key];
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <RequestIdField />
      <FormMessage state={state} />
      <Field id="taskTitle" label="Qué hay que hacer" required error={error("title")}>
        {(control) => (
          <Input
            {...control}
            name="title"
            autoComplete="off"
            maxLength={TITLE_MAX_LENGTH}
            placeholder="Por ejemplo: cambiar de posición"
            defaultValue={value("title")}
          />
        )}
      </Field>
      <Field id="taskNotes" label="Indicaciones (opcional)" error={error("notes")}>
        {(control) => (
          <Textarea
            {...control}
            name="notes"
            rows={2}
            maxLength={NOTES_MAX_LENGTH}
            defaultValue={value("notes")}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="taskRecurrence" label="Cada cuánto" required error={error("recurrence")}>
          {(control) => (
            <Select {...control} name="recurrence" defaultValue={value("recurrence", "daily")}>
              <option value="once">Una vez</option>
              <option value="daily">Todos los días</option>
              <option value="weekly">Una vez por semana (el mismo día)</option>
            </Select>
          )}
        </Field>
        <Field id="taskStartsOn" label="Desde (o el día)" required error={error("startsOn")}>
          {(control) => (
            <Input
              {...control}
              name="startsOn"
              type="date"
              min={today}
              defaultValue={value("startsOn", today)}
            />
          )}
        </Field>
        <Field id="taskShift" label="Turno" error={error("shiftId")}>
          {(control) => (
            <Select {...control} name="shiftId" defaultValue={value("shiftId")}>
              <option value="">Todo el día</option>
              {shifts.map((shift) => (
                <option key={shift.id} value={shift.id}>
                  {shift.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="taskAssignee" label="Quién la hace" required error={error("assignee")}>
          {(control) => (
            <Select {...control} name="assignee" defaultValue={value("assignee")}>
              <option value="">Elegí un rol o una persona</option>
              <optgroup label="Un rol (cualquiera de ese rol)">
                {roles.map((role) => (
                  <option key={role.roleId} value={`role:${role.roleId}`}>
                    {role.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Una persona">
                {people.map((person) => (
                  <option key={person.userId} value={`user:${person.userId}`}>
                    {person.name} · {person.roleName}
                  </option>
                ))}
              </optgroup>
            </Select>
          )}
        </Field>
      </div>
      <SubmitButton size="md" pendingLabel="Guardando…" className="self-start">
        Crear tarea
      </SubmitButton>
    </form>
  );
}

export function CompleteTaskButton({ taskId, title }: { taskId: string; title: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    completeTaskAction.bind(null, taskId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <FormMessage state={state} />
      <SubmitButton
        size="md"
        pendingLabel="Guardando…"
        className="self-start"
        aria-label={`Marcar hecha: ${title}`}
      >
        Marcar hecha
      </SubmitButton>
    </form>
  );
}

export function CancelTaskForm({ taskId }: { taskId: string }) {
  const [state, action] = useActionState<FormState, FormData>(
    cancelTaskAction.bind(null, taskId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      <Field
        id={`cancelReason-${taskId}`}
        label="¿Por qué se cancela?"
        required
        error={state?.fieldErrors?.cancelReason}
      >
        {(control) => (
          <Input
            {...control}
            name="cancelReason"
            autoComplete="off"
            maxLength={200}
            defaultValue={state?.values?.cancelReason ?? ""}
          />
        )}
      </Field>
      <SubmitButton variant="outline" size="md" pendingLabel="Cancelando…" className="self-start">
        Cancelar la tarea
      </SubmitButton>
    </form>
  );
}
