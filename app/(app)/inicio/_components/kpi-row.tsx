import { ListChecks, UserRound, Users } from "lucide-react";

import { countPresentNow } from "@/features/attendance/queries";
import { canDeliverAt } from "@/features/handover/rules";
import { countResidents } from "@/features/residents/queries";
import { countActiveMembers } from "@/features/users/queries";
import { inTenant } from "@/lib/actions";

import { duration } from "./format";
import type { HomeContext } from "./home-context";
import { KpiCard } from "./kpi-card";

/**
 * Indicadores de Inicio: pacientes activos y quién trabaja (o el personal
 * activo). Solo cuenta en la base: no trae las listas (auditoría, F5).
 */
export async function KpiRow({ home }: { home: HomeContext }) {
  const { context, permissions, site, now, current, canHandover } = home;
  const { counts, staffActive, present } = await inTenant(context, async (tx) => ({
    counts: await countResidents(tx),
    staffActive: permissions.has("staff.read") ? await countActiveMembers(tx) : null,
    present: permissions.has("attendance.read") ? await countPresentNow(tx, site.id, now) : null,
  }));

  return (
    <div className="grid grid-cols-2 gap-3">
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
      {present !== null ? (
        <KpiCard
          icon={UserRound}
          label="Trabajando ahora"
          value={String(present)}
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
  );
}
