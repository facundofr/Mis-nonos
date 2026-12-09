import { UsersRound } from "lucide-react";

import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { CareTeamCandidate, CareTeamRow } from "@/features/care-team/queries";

import { AssignCareTeamForm, RemoveCareTeamButton } from "./care-team-forms";

/**
 * Equipo tratante del paciente (B1, docs/decisions/0035): quiénes lo
 * atienden. Master y Administración lo arman; cada Profesional con
 * pacientes asignados ve solo esos en su ronda.
 */
export function CareTeamCard({
  residentId,
  team,
  candidates,
  canManage,
  notice,
}: {
  residentId: string;
  team: CareTeamRow[];
  /** Con care.manage y el paciente en cuidado; si no, null (no se puede sumar). */
  candidates: CareTeamCandidate[] | null;
  canManage: boolean;
  notice: "sumado" | "quitado" | null;
}) {
  const inTeam = new Set(team.map((row) => row.userId));
  const available = candidates?.filter((candidate) => !inTeam.has(candidate.userId)) ?? [];
  return (
    <Card id="equipo" aria-labelledby="equipo-titulo" className="scroll-mt-20">
      <CardHeader
        id="equipo-titulo"
        title="Equipo tratante"
        description={
          team.length === 0
            ? "Todavía no tiene profesionales asignados: lo ven todos en su ronda."
            : "Quienes lo atienden. Lo ven en su ronda de la semana."
        }
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        {notice ? (
          <Notice tone="success">
            {notice === "sumado" ? "Quedó sumado al equipo." : "Quedó fuera del equipo."}
          </Notice>
        ) : null}
        {team.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {team.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="flex min-w-0 items-center gap-2">
                  <UsersRound
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{row.name}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {row.specialtyName}
                    </span>
                  </span>
                </span>
                {canManage ? <RemoveCareTeamButton assignmentId={row.id} name={row.name} /> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {candidates !== null ? (
          available.length > 0 ? (
            <AssignCareTeamForm residentId={residentId} candidates={available} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {candidates.length === 0
                ? "No hay Profesionales con especialidad para sumar. Se cargan en Usuarios y roles."
                : "Ya están todos los Profesionales en el equipo."}
            </p>
          )
        ) : null}
      </div>
    </Card>
  );
}
