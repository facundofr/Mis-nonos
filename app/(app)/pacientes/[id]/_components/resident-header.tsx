import { Pencil, Siren, TriangleAlert } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { fullName, STATUS_LABELS } from "@/features/residents/format";
import type { AllergyRow, ResidentRow } from "@/features/residents/queries";
import { DISCHARGE_REASONS } from "@/features/residents/schemas";
import { formatDateKey } from "@/lib/time/format";

/**
 * Encabezado de la ficha: lo que salva vidas va arriba (habitación, edad,
 * cobertura, alergias e indicaciones en rojo) y el botón de Emergencia.
 */
export function ResidentHeader({
  resident,
  allergies,
  age,
  canEmergency,
  canUpdate,
  canStatus,
}: {
  resident: ResidentRow;
  allergies: AllergyRow[];
  age: number | null;
  canEmergency: boolean;
  canUpdate: boolean;
  canStatus: boolean;
}) {
  const id = resident.id;
  const name = fullName(resident);
  const discharged = resident.status === "discharged";
  return (
    <header className="flex flex-col gap-3 rounded-[14px] border bg-card p-4">
      <div className="flex items-center gap-3">
        <Avatar name={name} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight">{name}</h1>
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <Badge
              tone={
                resident.status === "active"
                  ? "success"
                  : resident.status === "hospitalized"
                    ? "info"
                    : "neutral"
              }
            >
              {STATUS_LABELS[resident.status as keyof typeof STATUS_LABELS]}
            </Badge>
            {resident.roomLabel ? <span>Hab. {resident.roomLabel}</span> : null}
            {age !== null ? <span>· {age} años</span> : null}
            <span>· {resident.admissionModality === "pami" ? "PAMI" : "Privado"}</span>
          </div>
        </div>
      </div>
      {resident.status === "hospitalized" ? (
        <Notice tone="info">
          Internado/a en {resident.hospitalizationPlace} desde{" "}
          {resident.hospitalizedSince ? formatDateKey(resident.hospitalizedSince) : "—"}.
        </Notice>
      ) : null}
      {discharged ? (
        <Notice tone="warning">
          Egresó el {resident.dischargeDate ? formatDateKey(resident.dischargeDate) : "—"} (
          {DISCHARGE_REASONS[resident.dischargeReason as keyof typeof DISCHARGE_REASONS]}). Sus
          datos se conservan.
        </Notice>
      ) : null}
      {allergies.length > 0 || resident.specialInstructions ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-danger-border bg-danger-surface px-3.5 py-3 text-sm text-danger-surface-foreground">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>
            {allergies.length > 0 ? (
              <b>
                Alergia a{" "}
                {allergies
                  .map((allergy) => allergy.substance.toLocaleLowerCase("es-AR"))
                  .join(", ")}
                .{" "}
              </b>
            ) : null}
            {resident.specialInstructions}
          </p>
        </div>
      ) : null}
      {!discharged && canEmergency ? (
        <Link
          href={`/pacientes/${id}/emergencia` as Route}
          prefetch={false}
          className="flex h-12 items-center justify-center gap-2 rounded-lg bg-destructive text-[15px] font-semibold text-destructive-foreground"
        >
          <Siren aria-hidden="true" className="size-5" />
          Emergencia
        </Link>
      ) : null}
      {!discharged && (canUpdate || canStatus) ? (
        <div className="flex flex-wrap gap-2">
          {canUpdate ? (
            <Link
              href={`/pacientes/${id}/editar` as Route}
              className={buttonClassName({ variant: "outline", size: "md" })}
            >
              <Pencil aria-hidden="true" className="size-4" />
              Editar datos
            </Link>
          ) : null}
          {canStatus ? (
            <Link
              href={`/pacientes/${id}/estado` as Route}
              className={buttonClassName({ variant: "outline", size: "md" })}
            >
              Internación o egreso
            </Link>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}
