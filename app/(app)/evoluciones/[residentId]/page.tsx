import { TriangleAlert } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { sinceText } from "@/components/care/evolution-round";
import { Avatar } from "@/components/ui/avatar";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import {
  evolvedThisWeek,
  lastEncounterOf,
  listSnippets,
  mySpecialty,
} from "@/features/care/queries";
import { fullName } from "@/features/residents/format";
import { getResident, listAllergies } from "@/features/residents/queries";
import { taskAssigneeOptions } from "@/features/tasks/queries";
import { inTenant } from "@/lib/actions";
import { getPermissions, requirePermission } from "@/lib/auth/authorization";
import { getSiteContext } from "@/lib/site/server";
import { formatDateKey } from "@/lib/time/format";
import { localDateKey, startOfLocalWeek, toLocal } from "@/lib/time/zoned";

import { TaskForm } from "../../pacientes/[id]/(ficha)/_components/task-forms";
import { EvolutionForm } from "../evolution-form";

export const metadata: Metadata = { title: "Evolucionar" };

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Evolucionar a un paciente (docs/decisions/0026), pensada para el
 * teléfono: el paciente y sus alergias, la última evolución de la
 * especialidad para leerla antes de escribir, y el formulario.
 */
export default async function EvolvePage({ params }: PageProps<"/evoluciones/[residentId]">) {
  const context = await requirePermission("care.record");
  const { residentId } = await params;
  if (!z.uuid().safeParse(residentId).success) notFound();
  const [{ site, today, shifts }, permissions] = await Promise.all([
    getSiteContext(context),
    getPermissions(context),
  ]);

  const now = new Date();
  const week = startOfLocalWeek(now, site.timezone);

  const data = await inTenant(context, async (tx) => {
    const specialty = await mySpecialty(tx, context.user.id);
    if (!specialty) return null;
    const resident = await getResident(tx, residentId);
    if (!resident) return { specialty, resident: null };
    return {
      specialty,
      resident,
      allergies: await listAllergies(tx, residentId),
      last: await lastEncounterOf(tx, { residentId, specialtyId: specialty.id }),
      // Cada profesional tiene su evolución de la semana (0039).
      doneThisWeek: await evolvedThisWeek(tx, {
        residentId,
        specialtyId: specialty.id,
        authorId: context.user.id,
        weekStart: week.at,
      }),
      // Las frases frecuentes activas de su especialidad (D14).
      snippets: await listSnippets(tx, { specialtyId: specialty.id, activeOnly: true }),
      // Para crear una tarea sin salir de acá (B4, 0036; R4).
      taskAssignees:
        permissions.has("tasks.manage") && ["active", "hospitalized"].includes(resident.status)
          ? await taskAssigneeOptions(tx)
          : null,
    };
  });
  // Sin especialidad, la ronda explica qué falta.
  if (!data) redirect("/evoluciones");
  const { specialty, resident } = data;
  if (!resident || ["admission_draft", "admission_cancelled"].includes(resident.status)) {
    notFound();
  }
  const allergies = data.allergies ?? [];
  const last = data.last ?? null;
  const snippets = (data.snippets ?? []).map(({ id, text }) => ({ id, text }));
  const name = fullName(resident);
  const inactive = !["active", "hospitalized"].includes(resident.status);
  const local = toLocal(now, site.timezone);
  const lastBy = last
    ? last.createdBy === context.user.id
      ? "vos"
      : (last.professionalName ?? last.authorName)
    : null;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <PageHeader title="Evolucionar" back={{ href: "/evoluciones", label: "Evoluciones" }} />

      <section
        aria-label="Paciente"
        className="flex flex-col gap-3 rounded-[14px] border bg-card p-4"
      >
        <div className="flex items-center gap-3">
          <Avatar name={name} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[17px] font-semibold">{name}</span>
            <span className="text-sm text-muted-foreground">
              {resident.roomLabel ? `Hab. ${resident.roomLabel}` : "Sin habitación"}
              {resident.status === "hospitalized" ? " · Internado/a fuera" : ""}
            </span>
          </span>
          <Link
            href={`/pacientes/${residentId}?tab=evoluciones` as Route}
            className="flex min-h-11 shrink-0 items-center px-1 text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
          >
            Ver ficha
          </Link>
        </div>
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
      </section>

      {last ? (
        <details className="rounded-[14px] border bg-card">
          <summary className="flex min-h-12 cursor-pointer flex-col justify-center gap-0.5 px-4 py-2.5">
            <span className="text-[15px] font-medium">
              Última de {specialty.name}: {sinceText(last.occurredAt, now, site.timezone)}
            </span>
            <span className="text-sm text-muted-foreground">Por {lastBy}. Tocá para leerla.</span>
          </summary>
          <div className="flex flex-col gap-2 border-t px-4 py-3.5">
            {last.notes ? (
              <p className="text-[15px] leading-relaxed whitespace-pre-line">{last.notes}</p>
            ) : (
              <p className="text-[15px]">{last.reason}</p>
            )}
            {last.instructions ? (
              <p className="text-[15px] leading-relaxed whitespace-pre-line">
                <span className="font-medium">Indicaciones: </span>
                {last.instructions}
              </p>
            ) : null}
            {last.nextControlOn ? (
              <p className="text-sm">
                <span className="font-medium">Próximo control: </span>
                {formatDateKey(last.nextControlOn)}
              </p>
            ) : null}
          </div>
        </details>
      ) : (
        <p className="text-sm text-muted-foreground">
          Es la primera evolución de {specialty.name} de {name}.
        </p>
      )}

      {data.doneThisWeek ? (
        <Notice tone="info">
          Ya hiciste su evolución de esta semana. Si hace falta, podés agregar otra.
        </Notice>
      ) : null}

      {inactive ? (
        <Notice tone="warning">
          {name} no está activo/a: no se le pueden registrar evoluciones.
        </Notice>
      ) : !specialty.active ? (
        <Notice tone="warning">
          Tu especialidad está desactivada: no se pueden guardar evoluciones. Avisale a
          Administración.
        </Notice>
      ) : (
        <EvolutionForm
          residentId={residentId}
          specialtyName={specialty.name}
          snippets={snippets}
          defaults={{
            date: localDateKey(local),
            time: `${pad(local.hour)}:${pad(local.minute)}`,
          }}
        />
      )}

      {/* Tareas con responsable (B4, 0036): se crean acá mismo, sin perder la evolución (R4). */}
      {!inactive && data.taskAssignees ? (
        <details id="nueva-tarea" className="group rounded-[14px] border bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-medium text-primary-ink underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
            ¿Hace falta que alguien haga algo? Crear una tarea para {name}
          </summary>
          <div className="px-4 pb-4">
            <TaskForm
              residentId={residentId}
              today={today}
              shifts={shifts.map((shift) => ({ id: shift.id, name: shift.name }))}
              people={data.taskAssignees.people}
              roles={data.taskAssignees.roles}
              stay
            />
          </div>
        </details>
      ) : null}
    </div>
  );
}
