"use client";

import { useActionState } from "react";

import { Field, Select } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import type { FormState } from "@/lib/forms";

import { assignCareTeamAction, removeCareTeamAction } from "./care-team-actions";

export function AssignCareTeamForm({
  residentId,
  candidates,
}: {
  residentId: string;
  candidates: { userId: string; name: string; specialtyName: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(
    assignCareTeamAction.bind(null, residentId),
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      <Field id="careTeamUser" label="Sumar al equipo" error={state?.fieldErrors?.userId}>
        {(control) => (
          <Select {...control} name="userId" defaultValue={state?.values?.userId ?? ""}>
            <option value="">Elegí un profesional</option>
            {candidates.map((candidate) => (
              <option key={candidate.userId} value={candidate.userId}>
                {candidate.name} · {candidate.specialtyName}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <SubmitButton size="md" pendingLabel="Sumando…" className="self-start">
        Sumar
      </SubmitButton>
    </form>
  );
}

export function RemoveCareTeamButton({
  assignmentId,
  name,
}: {
  assignmentId: string;
  name: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(
    removeCareTeamAction.bind(null, assignmentId),
    null,
  );
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <SubmitButton
        variant="outline"
        size="md"
        pendingLabel="Quitando…"
        aria-label={`Quitar a ${name} del equipo`}
      >
        Quitar
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
