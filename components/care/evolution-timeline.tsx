import { NotebookPen } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { EncounterRow } from "@/features/care/queries";
import {
  ENCOUNTER_LOCATIONS,
  EVOLUTION_REASON,
  type EncounterLocation,
} from "@/features/care/schemas";
import { formatDateKey, formatDateTime } from "@/lib/time/format";

/**
 * Evoluciones y atenciones de un paciente, de la más nueva a la más vieja
 * (docs/decisions/0026): el texto completo, quién y cuándo. Las anuladas
 * quedan tachadas, con el motivo.
 */
export function EvolutionTimeline({
  encounters,
  timeZone,
  emptyText,
}: {
  encounters: EncounterRow[];
  timeZone: string;
  emptyText: string;
}) {
  if (encounters.length === 0) {
    return (
      <EmptyState icon={NotebookPen} title="Sin evoluciones">
        {emptyText}
      </EmptyState>
    );
  }
  return (
    <ol className="divide-y">
      {encounters.map((encounter) => {
        const voided = Boolean(encounter.voidedAt);
        const isEvolution = encounter.reason === EVOLUTION_REASON && !encounter.professionalId;
        const author = encounter.professionalName ?? encounter.authorName;
        const profession = encounter.professionalName ? null : encounter.authorProfession;
        return (
          <li key={encounter.id} className="flex flex-col gap-2 px-5 py-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold">{encounter.specialtyName}</span>
              <span className="text-sm text-muted-foreground">
                {formatDateTime(encounter.occurredAt, timeZone)}
              </span>
              {voided ? <Badge tone="neutral">Anulada</Badge> : null}
              {!isEvolution ? (
                <Badge tone="info">
                  {ENCOUNTER_LOCATIONS[encounter.location as EncounterLocation] ?? "Atención"}
                </Badge>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">
              {author}
              {profession ? ` · ${profession}` : ""}
            </p>
            <div className={voided ? "text-muted-foreground line-through" : undefined}>
              {!isEvolution ? <p className="text-[15px] font-medium">{encounter.reason}</p> : null}
              {encounter.notes ? (
                <p className="text-[15px] leading-relaxed whitespace-pre-line">{encounter.notes}</p>
              ) : null}
              {encounter.instructions ? (
                <p className="mt-2 text-[15px] leading-relaxed whitespace-pre-line">
                  <span className="font-medium">Indicaciones: </span>
                  {encounter.instructions}
                </p>
              ) : null}
              {encounter.nextControlOn ? (
                <p className="mt-2 text-sm">
                  <span className="font-medium">Próximo control: </span>
                  {formatDateKey(encounter.nextControlOn)}
                </p>
              ) : null}
            </div>
            {voided ? (
              <p className="text-sm text-muted-foreground">
                Anulada por {encounter.voidedByName ?? "otra persona"}: {encounter.voidReason}
              </p>
            ) : null}
            <Link
              href={`/atenciones/${encounter.id}` as Route}
              className="w-fit text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
            >
              Ver detalle
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
