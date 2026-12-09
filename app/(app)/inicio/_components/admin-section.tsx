import { countRequests } from "@/features/admission-requests/queries";
import { listRecentActivity } from "@/features/activity/queries";
import { residentsWithMissingDocuments } from "@/features/documents/queries";
import { inTenant } from "@/lib/actions";

import type { HomeContext } from "./home-context";
import { MissingDocumentsCard } from "./missing-documents-card";
import { RecentActivityCard } from "./recent-activity-card";
import { SummaryLink } from "./summary-link";

/** Si el rol ve algo de este bloque (si no, Inicio ni lo espera). */
export function hasAdminSection(permissions: HomeContext["permissions"]): boolean {
  return (
    permissions.has("admission_requests.manage") ||
    permissions.has("documents.files") ||
    permissions.has("admissions.manage") ||
    permissions.has("audit.read_all")
  );
}

/**
 * Lo de Administración, al final de Inicio: las solicitudes abiertas (si hay
 * nuevas, ya están arriba, en "Tareas del turno"), los legajos incompletos y
 * la actividad reciente, plegada.
 */
export async function AdminSection({ home }: { home: HomeContext }) {
  const { context, permissions, site, now } = home;
  const canAllActivity = permissions.has("audit.read_all");
  const canDocuments = permissions.has("documents.files") || permissions.has("admissions.manage");
  const { requests, missing, activity } = await inTenant(context, async (tx) => ({
    requests: permissions.has("admission_requests.manage")
      ? await countRequests(tx, site.id)
      : null,
    missing: canDocuments ? await residentsWithMissingDocuments(tx) : null,
    activity: canAllActivity ? await listRecentActivity(tx) : [],
  }));
  const showRequests = requests !== null && requests.abiertas > 0 && requests.nuevas === 0;
  const showMissing = missing !== null && missing.total > 0;
  if (!showRequests && !showMissing && !canAllActivity) return null;

  return (
    <section aria-labelledby="administracion" className="flex flex-col gap-3">
      <h2
        id="administracion"
        className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase"
      >
        Administración
      </h2>
      {showRequests ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <SummaryLink
            href="/solicitudes"
            title="Solicitudes de ingreso"
            text={`${requests.abiertas} abierta${requests.abiertas === 1 ? "" : "s"}`}
          />
        </div>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {showMissing ? <MissingDocumentsCard missing={missing} /> : null}
        {canAllActivity ? (
          <RecentActivityCard activity={activity} now={now} timeZone={site.timezone} />
        ) : null}
      </div>
    </section>
  );
}
