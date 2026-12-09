import { ListChecks, UserRound, Users } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { listRecentActivity } from "@/features/activity/queries";
import { countRequests } from "@/features/admission-requests/queries";
import { presentNow } from "@/features/attendance/queries";
import {
  listEmergencies,
  mySpecialty,
  roundProgress,
  upcomingControls,
  weeklyRound,
  weekSummaryBySpecialty,
} from "@/features/care/queries";
import { residentsWithMissingDocuments } from "@/features/documents/queries";
import { canDeliverAt } from "@/features/handover/rules";
import { fullName } from "@/features/residents/format";
import { SETUP_CATALOGS_KEY, SETUP_HIDDEN_KEY } from "@/features/onboarding/content";
import { getSeenOnboarding } from "@/features/onboarding/server";
import { setupProgress } from "@/features/onboarding/service";
import { countResidents } from "@/features/residents/queries";
import { listMembers } from "@/features/users/queries";
import { inTenant } from "@/lib/actions";
import { isSectionHidden } from "@/lib/navigation/hidden";
import { getPermissions } from "@/lib/auth/authorization";
import { requireAppContext } from "@/lib/auth/session";
import { getSiteContext } from "@/lib/site/server";
import { formatDateKey, formatWhen } from "@/lib/time/format";
import { startOfLocalWeek } from "@/lib/time/zoned";

import { SetupChecklist } from "../guia/setup-checklist";
import { AgendaCard } from "./_components/agenda-card";
import { EmergencyCard } from "./_components/emergency-card";
import { duration, shiftDays } from "./_components/format";
import { HomeHeader } from "./_components/home-header";
import { KpiCard } from "./_components/kpi-card";
import { MissingDocumentsCard } from "./_components/missing-documents-card";
import { MyRoundCard } from "./_components/my-round-card";
import { RecentActivityCard } from "./_components/recent-activity-card";
import { SummaryLink } from "./_components/summary-link";
import { TaskBand, type TaskItem } from "./_components/task-band";
import { WeekSummaryCard } from "./_components/week-summary-card";

export const metadata: Metadata = { title: "Inicio" };

/**
 * Inicio (7.3-H), con la estructura de un CRM de residencias: saludo con el
 * turno, indicadores, las tareas del turno por urgencia y la agenda de
 * controles. Administración y Dirección suman solicitudes,
 * documentos faltantes y actividad reciente.
 */
export default async function HomePage() {
  const context = await requireAppContext();
  const [permissions, { site, current, today }, seen] = await Promise.all([
    getPermissions(context),
    getSiteContext(context),
    getSeenOnboarding(context),
  ]);
  // Onboarding de Administración: lista de puesta en marcha.
  const showSetup = permissions.has("settings.manage") && !seen.has(SETUP_HIDDEN_KEY);
  const setup = showSetup
    ? await inTenant(context, (tx) =>
        setupProgress(tx, context.tenant.organizationId, site, seen, SETUP_CATALOGS_KEY),
      )
    : null;
  const now = new Date();
  const firstName = context.user.name.split(" ")[0] || context.user.name;
  const canRead = permissions.has("residents.read");
  const canAllActivity = permissions.has("audit.read_all");
  const canDocuments = permissions.has("documents.files") || permissions.has("admissions.manage");
  const canCare = permissions.has("care.read");
  const canStaff = permissions.has("staff.read");
  // Asistente no hace el traspaso: sin enlaces a /turno (docs/decisions/0021).
  // Con el traspaso oculto del menú, Inicio tampoco lo enlaza.
  const canHandover =
    !isSectionHidden("turno") &&
    (permissions.has("handover.deliver") || permissions.has("handover.confirm"));

  // Evoluciones (docs/decisions/0026): la ronda del Profesional o el resumen
  // por especialidad para Administración.
  const week = startOfLocalWeek(now, site.timezone);

  const data = canRead
    ? await inTenant(context, async (tx) => {
        const specialty = permissions.has("care.record")
          ? await mySpecialty(tx, context.user.id)
          : null;
        return {
          myRound: specialty
            ? {
                specialty,
                ...roundProgress(
                  await weeklyRound(tx, {
                    siteId: site.id,
                    specialtyId: specialty.id,
                    weekStart: week.at,
                  }),
                ),
              }
            : null,
          weekSummary:
            !specialty && permissions.has("care.manage")
              ? await weekSummaryBySpecialty(tx, { siteId: site.id, weekStart: week.at })
              : null,
          counts: await countResidents(tx),
          emergencies: permissions.has("emergencies.manage")
            ? (await listEmergencies(tx, { siteId: site.id, limit: 10 })).filter(
                (item) => item.status === "open",
              )
            : [],
          controls: canCare ? await upcomingControls(tx, { siteId: site.id, today }) : null,
          staffActive: canStaff
            ? (await listMembers(tx)).filter((member) => member.status === "active").length
            : null,
          present: permissions.has("attendance.read") ? await presentNow(tx, site.id, now) : null,
          missing: canDocuments ? await residentsWithMissingDocuments(tx) : null,
          activity: canAllActivity ? await listRecentActivity(tx) : [],
          requests: permissions.has("admission_requests.manage")
            ? await countRequests(tx, site.id)
            : null,
        };
      })
    : null;

  const setupCard = setup ? <SetupChecklist progress={setup} /> : null;
  // Sin servicio de emergencias, la ficha de emergencia no tiene botón rojo:
  // Administración y Dirección lo ven acá hasta que se cargue (si está la
  // lista de puesta en marcha, ya lo muestra ella).
  const missingEmergencyService =
    !site.emergencyServicePhone &&
    !setup &&
    (permissions.has("settings.manage") || permissions.has("audit.read_all"));
  const emergencyServiceNotice = missingEmergencyService ? (
    <Notice tone="warning">
      <p className="font-semibold">Falta cargar el servicio de emergencias.</p>
      <p>
        Sin él, las fichas de emergencia no tienen el botón para llamar a la ambulancia.{" "}
        {permissions.has("settings.manage") ? (
          <Link
            href={"/configuracion/residencia" as Route}
            className="font-medium underline underline-offset-4"
          >
            Cargarlo ahora
          </Link>
        ) : (
          "Pedíselo a la administración."
        )}
      </p>
    </Notice>
  ) : null;

  const header = (
    <HomeHeader firstName={firstName} now={now} timeZone={site.timezone} current={current} />
  );

  if (!data) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        {emergencyServiceNotice}
        {setupCard}
        <p className="text-muted-foreground">
          {context.membership.organizationName} · {context.membership.roleName}
        </p>
      </div>
    );
  }

  const {
    counts,
    emergencies,
    controls,
    staffActive,
    present,
    missing,
    activity,
    requests,
    myRound,
    weekSummary,
  } = data;
  const weekLabel = `Semana del lunes ${formatDateKey(week.date).slice(0, 5)}`;
  const nowTasks: TaskItem[] = [
    ...emergencies.map((item) => ({
      key: item.id,
      href: `/emergencias/${item.id}` as Route,
      title: (
        <>
          <b className="font-semibold">
            Emergencia en curso ·{" "}
            {fullName({ firstName: item.residentFirstName, lastName: item.residentLastName })}
          </b>
        </>
      ),
      meta: `Desde ${formatWhen(item.startedAt, now, site.timezone)}`,
      urgent: true,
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
  ];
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
    ) : null;

  const agendaUntil = shiftDays(today, 30);
  const agenda = (controls ?? []).filter((item) => item.nextControlOn <= agendaUntil);

  const adminCards = [
    requests && requests.abiertas > 0 ? (
      <SummaryLink
        key="solicitudes"
        href="/solicitudes"
        title="Solicitudes de ingreso"
        text={`${
          requests.nuevas > 0
            ? `${requests.nuevas} nueva${requests.nuevas === 1 ? "" : "s"} sin revisar · `
            : ""
        }${requests.abiertas} abierta${requests.abiertas === 1 ? "" : "s"}`}
      />
    ) : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      {header}
      {emergencyServiceNotice}

      {myRound ? (
        <MyRoundCard
          specialtyName={myRound.specialty.name}
          done={myRound.done}
          total={myRound.total}
          weekLabel={weekLabel}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KpiCard
          icon={Users}
          label="Pacientes activos"
          value={String(counts.active + counts.hospitalized)}
          detail={
            counts.hospitalized > 0
              ? `${counts.hospitalized} internado${counts.hospitalized === 1 ? "" : "s"} fuera`
              : "Ver pacientes"
          }
          href="/pacientes"
        />
        {present ? (
          <KpiCard
            icon={UserRound}
            label="Trabajando ahora"
            value={String(present.length)}
            detail={staffActive !== null ? `de ${staffActive} · ver fichaje` : "Ver fichaje"}
            href="/fichaje"
          />
        ) : staffActive !== null ? (
          <KpiCard
            icon={UserRound}
            label="Personal activo"
            value={String(staffActive)}
            detail="Ver personal"
            href="/empleados"
          />
        ) : canHandover ? (
          <KpiCard
            icon={ListChecks}
            label="Traspaso de turno"
            value={
              !current
                ? "—"
                : canDeliverAt(current, now)
                  ? "Ahora"
                  : `${duration(current.endsAt.getTime() - now.getTime())}`
            }
            detail={!current ? "Sin turno en curso" : "Ir al traspaso"}
            href="/turno"
          />
        ) : null}
      </div>

      {setupCard}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card aria-labelledby="tareas" className="overflow-hidden">
          <CardHeader
            id="tareas"
            title="Tareas del turno"
            description="Emergencias en curso y entrega del turno."
            action={handoverAction}
          />
          <div className="divide-y">
            <TaskBand
              title="Ahora"
              hint={canHandover ? "emergencias y entrega" : "emergencias"}
              items={nowTasks}
            />
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          {permissions.has("emergency.view") ? <EmergencyCard /> : null}

          {controls ? <AgendaCard agenda={agenda} today={today} /> : null}

          {weekSummary ? (
            <WeekSummaryCard
              summary={weekSummary}
              weekLabel={weekLabel}
              canManageUsers={permissions.has("users.manage")}
              now={now}
              timeZone={site.timezone}
            />
          ) : null}
        </div>
      </div>

      {adminCards.length > 0 || (missing && missing.total > 0) || canAllActivity ? (
        <section aria-labelledby="administracion" className="flex flex-col gap-3">
          <h2
            id="administracion"
            className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase"
          >
            Administración
          </h2>
          {adminCards.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">{adminCards}</div>
          ) : null}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {missing && missing.total > 0 ? <MissingDocumentsCard missing={missing} /> : null}

            {canAllActivity ? (
              <RecentActivityCard activity={activity} now={now} timeZone={site.timezone} />
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
