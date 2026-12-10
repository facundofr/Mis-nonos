import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CardSkeleton, KpiSkeleton } from "@/components/ui/skeleton";
import { Notice } from "@/components/ui/notice";
import { mySpecialty } from "@/features/care/queries";
import { SETUP_HIDDEN_KEY } from "@/features/onboarding/content";
import { getSeenOnboarding } from "@/features/onboarding/server";
import { inTenant } from "@/lib/actions";
import { getPermissions } from "@/lib/auth/authorization";
import { requireAppContext } from "@/lib/auth/session";
import { isSectionHidden } from "@/lib/navigation/hidden";
import { getSiteContext } from "@/lib/site/server";
import { formatDateKey } from "@/lib/time/format";
import { startOfLocalWeek } from "@/lib/time/zoned";

import { AdminSection, hasAdminSection } from "./_components/admin-section";
import { Agenda } from "./_components/agenda-card";
import { Birthdays } from "./_components/birthdays-card";
import { EmergencyCard } from "./_components/emergency-card";
import type { HomeContext } from "./_components/home-context";
import { HomeHeader } from "./_components/home-header";
import { KpiRow } from "./_components/kpi-row";
import { MyRound } from "./_components/my-round-card";
import { SetupSection } from "./_components/setup-section";
import { taskSources, TodayTasks } from "./_components/today-tasks";
import { WeekSummary } from "./_components/week-summary-card";

export const metadata: Metadata = { title: "Inicio" };

/**
 * Inicio (7.3-H), ordenado por urgencia (auditoría, U1): arriba lo que pide
 * acción hoy (tareas del turno, emergencia, la ronda del Profesional y la
 * puesta en marcha); después cómo está la residencia (indicadores,
 * evoluciones de la semana y agenda) y, al final, lo de Administración, con
 * la actividad plegada.
 *
 * Cada bloque hace su consulta y llega cuando está (Suspense, auditoría F5):
 * lo lento no frena lo demás. Los conteos se hacen en la base, sin traer
 * listas enteras.
 */
export default async function HomePage() {
  const context = await requireAppContext();
  const [permissions, { site, current, today }, seen] = await Promise.all([
    getPermissions(context),
    getSiteContext(context),
    getSeenOnboarding(context),
  ]);
  // La especialidad decide qué bloques hay: la ronda del Profesional o el
  // resumen por especialidad de Administración (docs/decisions/0026).
  const specialty = permissions.has("care.record")
    ? await inTenant(context, (tx) => mySpecialty(tx, context.user.id))
    : null;
  const now = new Date();
  const week = startOfLocalWeek(now, site.timezone);
  const home: HomeContext = {
    context,
    permissions,
    site,
    current,
    today,
    now,
    weekStart: week.at,
    weekLabel: `Semana del lunes ${formatDateKey(week.date).slice(0, 5)}`,
    specialty,
    // Asistente no hace el traspaso (docs/decisions/0021) y, mientras esté
    // oculto (docs/decisions/0028), Inicio no lo enlaza.
    canHandover:
      !isSectionHidden("turno") &&
      (permissions.has("handover.deliver") || permissions.has("handover.confirm")),
  };
  const firstName = context.user.name.split(" ")[0] || context.user.name;
  const canRead = permissions.has("residents.read");

  // Onboarding de Administración: lista de puesta en marcha.
  const showSetup = permissions.has("settings.manage") && !seen.has(SETUP_HIDDEN_KEY);
  const setupCard = showSetup ? (
    <Suspense fallback={<CardSkeleton rows={3} />}>
      <SetupSection home={home} seen={seen} />
    </Suspense>
  ) : null;
  // Sin servicio de emergencias, la ficha de emergencia no tiene botón rojo:
  // Administración lo ve acá hasta que se cargue (si está la lista de puesta
  // en marcha, ya lo muestra ella).
  const missingEmergencyService =
    !site.emergencyServicePhone &&
    !showSetup &&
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

  if (!canRead) {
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

  return (
    <div className="flex flex-col gap-6">
      {header}
      {emergencyServiceNotice}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Lo que pide acción hoy. */}
        <div className="flex min-w-0 flex-col gap-6">
          {taskSources(home).length > 0 ? (
            <Suspense fallback={<CardSkeleton rows={1} />}>
              <TodayTasks home={home} />
            </Suspense>
          ) : null}
          {permissions.has("emergency.view") ? <EmergencyCard /> : null}
          {specialty ? (
            <Suspense fallback={<CardSkeleton rows={1} />}>
              <MyRound home={home} />
            </Suspense>
          ) : null}
          {setupCard}
        </div>

        {/* Cómo está la residencia. */}
        <div className="flex min-w-0 flex-col gap-4">
          <Suspense
            fallback={
              <div className="grid grid-cols-2 gap-3">
                <KpiSkeleton />
                <KpiSkeleton />
              </div>
            }
          >
            <KpiRow home={home} />
          </Suspense>
          {/* Cumpleaños (D15): si no hay, no ocupa lugar (ni mientras carga). */}
          <Suspense fallback={null}>
            <Birthdays home={home} />
          </Suspense>
          {!specialty && permissions.has("care.manage") ? (
            <Suspense fallback={<CardSkeleton rows={2} />}>
              <WeekSummary home={home} />
            </Suspense>
          ) : null}
          {permissions.has("care.read") ? (
            <Suspense fallback={<CardSkeleton rows={2} />}>
              <Agenda home={home} />
            </Suspense>
          ) : null}
        </div>
      </div>

      {hasAdminSection(permissions) ? (
        <Suspense fallback={<CardSkeleton rows={2} />}>
          <AdminSection home={home} />
        </Suspense>
      ) : null}
    </div>
  );
}
