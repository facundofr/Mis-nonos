import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Notice } from "@/components/ui/notice";
import { listEntityActivity } from "@/features/activity/queries";
import { listEncounters, mySpecialty, residentEncounterSpecialties } from "@/features/care/queries";
import { careTeamCandidates, listCareTeam } from "@/features/care-team/queries";
import { listResidentDocuments } from "@/features/documents/queries";
import { ageOn, fullName } from "@/features/residents/format";
import { getResident, listAllergies, listContacts } from "@/features/residents/queries";
import { listDocumentTypes } from "@/features/settings/queries";
import { listResidentTasks, taskAssigneeOptions } from "@/features/tasks/queries";
import { listVitalSigns } from "@/features/vitals/queries";
import { latestValues, outOfRange } from "@/features/vitals/ranges";
import { inTenant } from "@/lib/actions";
import { getPermissions, requirePermission } from "@/lib/auth/authorization";
import { getSiteContext } from "@/lib/site/server";
import { localDateKey, toLocal } from "@/lib/time/zoned";

import { PageTip } from "../../../guia/page-tip";
import { ActivityTab } from "./_components/activity-tab";
import { CareTeamCard } from "./_components/care-team-card";
import { ContactsTab } from "./_components/contacts-tab";
import { EvolutionsTab } from "./_components/evolutions-tab";
import { FichaTabs } from "./_components/ficha-tabs";
import { LegajoTab } from "./_components/legajo-tab";
import { ResidentHeader } from "./_components/resident-header";
import { SummaryTab } from "./_components/summary-tab";
import { TasksTab } from "./_components/tasks-tab";
import { EVOLUTIONS_MAX, EVOLUTIONS_PAGE, TABS, type TabKey } from "./_components/tabs";
import { VitalsTab } from "./_components/vitals-tab";

export const metadata: Metadata = { title: "Ficha del paciente" };

/** Ficha del paciente (diseños MovilFicha y Ficha, con las pestañas de F.7). */
export default async function ResidentPage({ params, searchParams }: PageProps<"/pacientes/[id]">) {
  const context = await requirePermission("residents.read");
  const { id } = await params;
  const query = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const [permissions, { site, today, shifts, current }] = await Promise.all([
    getPermissions(context),
    getSiteContext(context),
  ]);
  const tabs = TABS.filter((tab) => !("permission" in tab) || permissions.has(tab.permission));
  const tab: TabKey = tabs.some((item) => item.key === query.tab)
    ? (query.tab as TabKey)
    : "resumen";
  const specialtyFilter = z.uuid().safeParse(query.especialidad);
  const evolutionsLimit = query.mas ? EVOLUTIONS_MAX : EVOLUTIONS_PAGE;

  const data = await inTenant(context, async (tx) => {
    const resident = await getResident(tx, id);
    if (
      !resident ||
      resident.status === "admission_draft" ||
      resident.status === "admission_cancelled"
    ) {
      return null;
    }
    return {
      resident,
      allergies: await listAllergies(tx, id),
      contacts: await listContacts(tx, id),
      activity: tab === "actividad" ? await listEntityActivity(tx, { type: "resident", id }) : [],
      documentTypes: tab === "legajo" ? await listDocumentTypes(tx) : [],
      documents: tab === "legajo" ? await listResidentDocuments(tx, id) : new Map(),
      evolutions:
        tab === "evoluciones"
          ? await listEncounters(tx, {
              siteId: resident.siteId,
              residentId: id,
              specialtyId: specialtyFilter.success ? specialtyFilter.data : undefined,
              limit: evolutionsLimit,
            })
          : [],
      evolutionSpecialties: tab === "evoluciones" ? await residentEncounterSpecialties(tx, id) : [],
      // Equipo tratante (B1, 0035): en la pestaña Evoluciones, con care.read.
      careTeam: tab === "evoluciones" ? await listCareTeam(tx, id) : [],
      careTeamCandidates:
        tab === "evoluciones" &&
        permissions.has("care.manage") &&
        ["active", "hospitalized"].includes(resident.status)
          ? await careTeamCandidates(tx)
          : null,
      mySpecialty:
        tab === "evoluciones" && permissions.has("care.record")
          ? await mySpecialty(tx, context.user.id)
          : null,
      // Tareas (B4, 0036): las vigentes y, para crear, a quién se le pueden dar.
      tasks: tab === "tareas" ? await listResidentTasks(tx, id) : [],
      taskAssignees:
        tab === "tareas" &&
        permissions.has("tasks.manage") &&
        ["active", "hospitalized"].includes(resident.status)
          ? await taskAssigneeOptions(tx)
          : null,
      // Los últimos controles alcanzan para el último valor de cada medida.
      vitals: tab === "controles" ? await listVitalSigns(tx, { residentId: id, limit: 50 }) : [],
    };
  });
  if (!data) notFound();
  const {
    resident,
    allergies,
    contacts,
    activity,
    documentTypes,
    documents,
    evolutions,
    evolutionSpecialties,
  } = data;
  const name = fullName(resident);
  const age = ageOn(resident.birthDate, today);
  const canUpdate = permissions.has("residents.update");
  const canContacts = permissions.has("contacts.manage");
  const canStatus = permissions.has("residents.status") || permissions.has("residents.discharge");
  const discharged = resident.status === "discharged";
  const inCare = ["active", "hospitalized"].includes(resident.status);
  const now = new Date();
  const local = toLocal(now, site.timezone);
  const savedVital = query.cargado ? data.vitals.find((row) => row.id === query.cargado) : null;

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/pacientes"
        className="w-fit text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
      >
        ‹ Pacientes
      </Link>

      {query.ingreso === "confirmado" ? (
        <Notice tone="success">
          Ingreso confirmado. {name} ya figura entre los pacientes activos.
        </Notice>
      ) : null}
      {query.guardado ? <Notice tone="success">Los datos quedaron guardados.</Notice> : null}

      <ResidentHeader
        resident={resident}
        allergies={allergies}
        age={age}
        canEmergency={permissions.has("emergency.view")}
        canUpdate={canUpdate}
        canStatus={canStatus}
      />

      {/* El consejo va después del paciente: lo primero es saber a quién se mira (U3). */}
      <PageTip context={context} tip="ficha" />

      <FichaTabs residentId={id} tabs={tabs} current={tab} />

      {tab === "resumen" ? (
        <SummaryTab
          resident={resident}
          allergies={allergies}
          age={age}
          canEditAllergies={canUpdate && !discharged}
        />
      ) : null}

      {tab === "evoluciones" ? (
        <CareTeamCard
          residentId={id}
          team={data.careTeam}
          candidates={data.careTeamCandidates}
          canManage={permissions.has("care.manage")}
          notice={query.equipo === "sumado" || query.equipo === "quitado" ? query.equipo : null}
        />
      ) : null}

      {tab === "evoluciones" ? (
        <EvolutionsTab
          residentId={id}
          evolutions={evolutions}
          specialties={evolutionSpecialties}
          specialtyId={specialtyFilter.success ? specialtyFilter.data : null}
          limit={evolutionsLimit}
          canEvolve={Boolean(data.mySpecialty) && inCare}
          timeZone={site.timezone}
          pdfMonthToday={permissions.has("care.export") ? today : null}
        />
      ) : null}

      {tab === "controles" ? (
        <VitalsTab
          residentId={id}
          latest={latestValues(data.vitals)}
          saved={savedVital ? outOfRange(savedVital) : null}
          canRecord={permissions.has("vitals.record") && inCare}
          defaults={{
            date: localDateKey(local),
            time: `${String(local.hour).padStart(2, "0")}:${String(local.minute).padStart(2, "0")}`,
          }}
          now={now}
          timeZone={site.timezone}
        />
      ) : null}

      {tab === "tareas" ? (
        <TasksTab
          residentId={id}
          tasks={data.tasks}
          notice={typeof query.tarea === "string" ? query.tarea : null}
          today={today}
          current={current ? { shiftId: current.shift.id, shiftDate: current.shiftDate } : null}
          timeZone={site.timezone}
          currentUserId={context.user.id}
          canManage={permissions.has("tasks.manage")}
          canCancelAny={permissions.has("care.manage")}
          form={
            data.taskAssignees
              ? {
                  ...data.taskAssignees,
                  shifts: shifts.map((shift) => ({ id: shift.id, name: shift.name })),
                }
              : null
          }
        />
      ) : null}

      {tab === "contactos" ? (
        <ContactsTab residentId={id} contacts={contacts} canManage={canContacts && !discharged} />
      ) : null}

      {tab === "legajo" ? (
        <LegajoTab
          residentId={id}
          modality={resident.admissionModality}
          types={documentTypes}
          documents={documents}
          canSeeFiles={permissions.has("documents.files")}
          discharged={discharged}
        />
      ) : null}

      {tab === "actividad" ? <ActivityTab items={activity} timeZone={site.timezone} /> : null}
    </div>
  );
}
