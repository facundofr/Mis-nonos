import { NotebookPen } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { z } from "zod";

import { ProgressBar, RoundList, WeekSummaryList } from "@/components/care/evolution-round";
import { buttonClassName } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import {
  getSpecialty,
  mySpecialty,
  roundProgress,
  weeklyRound,
  weekSummaryBySpecialty,
  type RoundRow,
} from "@/features/care/queries";
import { countMyAssignments } from "@/features/care-team/queries";
import { fullName } from "@/features/residents/format";
import { inTenant } from "@/lib/actions";
import { getPermissions, requirePermission } from "@/lib/auth/authorization";
import { getSiteContext } from "@/lib/site/server";
import { formatDateKey } from "@/lib/time/format";
import { startOfLocalWeek } from "@/lib/time/zoned";

import { PageTip } from "../../guia/page-tip";
import { ClearDraft } from "../evolution-form";

export const metadata: Metadata = { title: "Evoluciones" };

const id = z.uuid();

/** El siguiente que falta después de uno, en el orden de la ronda (vuelve al principio). */
function nextPending(rows: RoundRow[], afterId: string): RoundRow | null {
  const pending = (row: RoundRow) => row.status === "active" && !row.doneThisWeek;
  const index = rows.findIndex((row) => row.residentId === afterId);
  const ordered = index >= 0 ? [...rows.slice(index + 1), ...rows.slice(0, index)] : rows;
  return ordered.find(pending) ?? null;
}

function RoundSection({
  title,
  rows,
  children,
}: {
  title: string;
  rows: RoundRow[];
  children: React.ReactNode;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">
        {title} <span className="font-normal text-muted-foreground">({rows.length})</span>
      </h2>
      {children}
    </section>
  );
}

/**
 * Evoluciones (docs/decisions/0026). Para el Profesional, la ronda de la
 * semana de su especialidad: a quién le falta y a quién ya evolucionó. Para
 * Administración y el Master, el resumen por especialidad y, al elegir una,
 * su ronda (para ver quién falta).
 */
export default async function EvolutionsPage({ searchParams }: PageProps<"/evoluciones">) {
  const context = await requirePermission("care.record");
  const query = await searchParams;
  const [{ site }, permissions] = await Promise.all([
    getSiteContext(context),
    getPermissions(context),
  ]);
  const now = new Date();
  const week = startOfLocalWeek(now, site.timezone);
  const weekLabel = `Semana del lunes ${formatDateKey(week.date).slice(0, 5)}`;
  const specialtyParam = id.safeParse(query.especialidad);

  const data = await inTenant(context, async (tx) => {
    const mine = await mySpecialty(tx, context.user.id);
    const viewed =
      !mine && specialtyParam.success && permissions.has("care.manage")
        ? await getSpecialty(tx, specialtyParam.data)
        : null;
    const specialty = mine ?? viewed;
    return {
      mine,
      specialty,
      round: specialty
        ? await weeklyRound(tx, {
            siteId: site.id,
            specialtyId: specialty.id,
            weekStart: week.at,
            // La ronda propia: con pacientes asignados, solo esos (B1, 0035).
            assignedTo: mine ? context.user.id : undefined,
          })
        : [],
      assigned: mine
        ? await countMyAssignments(tx, { userId: context.user.id, siteId: site.id })
        : 0,
      summary:
        !specialty && permissions.has("care.manage")
          ? await weekSummaryBySpecialty(tx, { siteId: site.id, weekStart: week.at })
          : null,
    };
  });

  // Administración o Master: el resumen por especialidad.
  if (data.summary) {
    const { rows, residents } = data.summary;
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <PageHeader
          title="Evoluciones de la semana"
          description={`${weekLabel}. Cuenta los ${residents} pacientes que están en la residencia.`}
        />
        <Card>
          <CardHeader
            title="Por especialidad"
            description="Elegí una para ver a quién le falta la evolución."
          />
          {rows.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title="Todavía no hay profesionales con especialidad"
              action={
                permissions.has("users.manage") ? (
                  <Link
                    href="/usuarios"
                    className={buttonClassName({ variant: "outline", size: "md" })}
                  >
                    Ir a Usuarios y roles
                  </Link>
                ) : undefined
              }
            >
              Al crear o editar el usuario de cada Profesional, elegile su especialidad: así sus
              evoluciones aparecen acá.
            </EmptyState>
          ) : (
            <WeekSummaryList
              rows={rows}
              residents={residents}
              now={now}
              timeZone={site.timezone}
              hrefFor={(specialtyId) => `/evoluciones?especialidad=${specialtyId}` as Route}
            />
          )}
        </Card>
      </div>
    );
  }

  // Profesional sin especialidad cargada.
  if (!data.specialty) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <PageHeader title="Evoluciones" />
        <Notice tone="warning">
          Tu cuenta todavía no tiene especialidad. Pedile a Administración que la cargue en tu ficha
          de usuario y vas a ver acá a tus pacientes de la semana.
        </Notice>
      </div>
    );
  }

  const { specialty, round, mine, assigned } = data;
  const readOnly = !mine;
  const { done, total } = roundProgress(round);
  const pending = round.filter((row) => row.status === "active" && !row.doneThisWeek);
  const finished = round.filter((row) => row.status === "active" && row.doneThisWeek);
  const away = round.filter((row) => row.status !== "active");
  const savedParam = id.safeParse(query.guardada);
  const saved = savedParam.success
    ? round.find((row) => row.residentId === savedParam.data)
    : undefined;
  const next = saved ? nextPending(round, saved.residentId) : null;
  const hrefFor = (residentId: string) =>
    (readOnly
      ? `/pacientes/${residentId}?tab=evoluciones&especialidad=${specialty.id}`
      : `/evoluciones/${residentId}`) as Route;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title={readOnly ? `Evoluciones de ${specialty.name}` : "Evoluciones"}
        description={readOnly ? weekLabel : `${specialty.name} · ${weekLabel}`}
        back={readOnly ? { href: "/evoluciones", label: "Evoluciones de la semana" } : undefined}
      />

      {saved ? (
        <div className="flex flex-col gap-3 rounded-[14px] border bg-success p-4 text-success-foreground">
          <ClearDraft residentId={saved.residentId} />
          <p role="status" className="text-[15px] font-semibold">
            Evolución de {fullName(saved)} guardada.
          </p>
          {next ? (
            <Link
              href={`/evoluciones/${next.residentId}` as Route}
              className={buttonClassName({ size: "lg" })}
            >
              Siguiente: {fullName(next)}
              {next.roomLabel ? ` · Hab. ${next.roomLabel}` : ""}
            </Link>
          ) : (
            <p className="text-sm">No te falta nadie esta semana. ¡Ronda completa!</p>
          )}
        </div>
      ) : null}

      {readOnly ? null : <PageTip context={context} tip="evoluciones" />}

      {!specialty.active ? (
        <Notice tone="warning">
          {readOnly
            ? "Esta especialidad está desactivada."
            : "Tu especialidad está desactivada: no se pueden guardar evoluciones. Avisale a Administración."}
        </Notice>
      ) : null}

      <Card className="flex flex-col gap-2 p-4">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[15px] font-semibold">
            {readOnly ? "Evolucionados esta semana" : "Tu ronda"}
          </span>
          <span className="text-[15px] font-semibold tabular-nums">
            {done} de {total}
          </span>
        </span>
        <ProgressBar value={done} max={total} />
        {!readOnly && assigned > 0 ? (
          <span className="text-sm text-muted-foreground">
            {assigned === 1
              ? "Ves al paciente que tenés asignado en su equipo tratante."
              : `Ves a los ${assigned} pacientes que tenés asignados en su equipo tratante.`}
          </span>
        ) : null}
      </Card>

      {total === 0 && away.length === 0 ? (
        <Card>
          <EmptyState icon={NotebookPen} title="No hay pacientes activos">
            Cuando haya pacientes en la residencia, van a aparecer acá.
          </EmptyState>
        </Card>
      ) : null}

      <RoundSection
        title={readOnly ? "Les falta esta semana" : "Te faltan esta semana"}
        rows={pending}
      >
        <RoundList
          rows={pending}
          hrefFor={hrefFor}
          now={now}
          timeZone={site.timezone}
          currentUserId={readOnly ? undefined : context.user.id}
        />
      </RoundSection>

      <RoundSection title="Ya evolucionados ✓" rows={finished}>
        <RoundList
          rows={finished}
          hrefFor={hrefFor}
          now={now}
          timeZone={site.timezone}
          currentUserId={readOnly ? undefined : context.user.id}
        />
      </RoundSection>

      <RoundSection title="Internados fuera (no cuentan)" rows={away}>
        <RoundList
          rows={away}
          hrefFor={hrefFor}
          now={now}
          timeZone={site.timezone}
          currentUserId={readOnly ? undefined : context.user.id}
        />
      </RoundSection>
    </div>
  );
}
