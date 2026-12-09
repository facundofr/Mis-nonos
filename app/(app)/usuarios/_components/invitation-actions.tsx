"use client";

import { useActionState } from "react";

import { FormMessage, SubmitButton } from "@/components/ui/form-status";
import type { FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";

import { resendInvitationAction, revokeInvitationAction, type InvitationResult } from "../actions";
import { CopyLink } from "./copy-link";

/** Reenviar o anular una invitación pendiente (lista de Usuarios y roles). */
export function InvitationActions({ invitationId }: { invitationId: string }) {
  const [resent, resend] = useActionState<FormState<InvitationResult>, FormData>(
    resendInvitationAction.bind(null, invitationId),
    null,
  );
  const [revoked, revoke] = useActionState<FormState, FormData>(
    revokeInvitationAction.bind(null, invitationId),
    null,
  );
  return (
    <div className="flex flex-col gap-2">
      <div className={cn("flex flex-wrap gap-2", revoked?.success && "hidden")}>
        <form action={resend}>
          <SubmitButton variant="outline" size="md" pendingLabel="Reenviando…">
            Reenviar
          </SubmitButton>
        </form>
        <form action={revoke}>
          <SubmitButton variant="ghost" size="md" pendingLabel="Anulando…">
            Anular
          </SubmitButton>
        </form>
      </div>
      <FormMessage state={revoked ?? resent} />
      {resent?.data ? <CopyLink link={resent.data.link} /> : null}
    </div>
  );
}
