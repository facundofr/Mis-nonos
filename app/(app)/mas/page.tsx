import { ChevronRight, Lightbulb, LogOut, QrCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { groupNavItems, visibleNavItems, type NavItem } from "@/components/layout/nav-items";
import { PendingHint } from "@/components/layout/pending-hint";
import { ThemeToggle } from "@/components/theme-toggle";
import { recentRecords } from "@/features/attendance/queries";
import { isInside } from "@/features/attendance/rules";
import { inTenant } from "@/lib/actions";
import { Avatar } from "@/components/ui/avatar";
import { signOutAction } from "@/lib/auth/actions";
import { getPermissions } from "@/lib/auth/authorization";
import { requireAppContext } from "@/lib/auth/session";
import { getSiteContext } from "@/lib/site/server";
import { formatWhen } from "@/lib/time/format";

import { resetOnboardingAction } from "../guia/actions";

export const metadata: Metadata = { title: "Más" };

/*
 * Indicadores del mes (B5, docs/decisions/0031): por ahora se suma acá, en
 * "Más", y no en NAV_ITEMS (components/layout/nav-items.ts). Para que
 * aparezca también en el menú lateral de escritorio, se mueve a NAV_ITEMS.
 */
const INDICATORS_ITEM: NavItem = {
  key: "indicadores",
  label: "Indicadores",
  href: "/indicadores",
  icon: "audit",
  section: "gestion",
  anyOf: ["reports.read"],
  mobile: "more",
};

/** Más (diseño MovilMas): perfil, secciones según el rol, apariencia y salir. */
export default async function MorePage() {
  const context = await requireAppContext();
  const [permissions, site] = await Promise.all([getPermissions(context), getSiteContext(context)]);
  const [lastRecord] = permissions.has("attendance.record")
    ? await inTenant(context, (tx) =>
        recentRecords(tx, { siteId: site.site.id, userId: context.user.id }),
      )
    : [];
  const now = new Date();
  const groups = groupNavItems([
    ...visibleNavItems(permissions).filter((item) => item.mobile === "more"),
    ...(permissions.has("reports.read") ? [INDICATORS_ITEM] : []),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Más</h1>

      <Link
        href="/perfil"
        className="flex items-center gap-3 rounded-[14px] border bg-card p-4 hover:bg-muted/60"
      >
        <Avatar name={context.user.name} size="lg" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{context.user.name}</span>
          <span className="truncate text-sm text-muted-foreground">
            {context.membership.roleName}
            {site.current ? ` · Turno ${site.current.shift.name.toLocaleLowerCase("es-AR")}` : ""}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
      </Link>

      {permissions.has("attendance.record") ? (
        <section
          aria-labelledby="asistencia"
          className="flex items-start gap-3 rounded-[14px] border bg-card p-4"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-secondary-foreground">
            <QrCode aria-hidden="true" className="size-5" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id="asistencia" className="font-semibold">
              Asistencia
            </h2>
            <span className="text-sm text-muted-foreground">
              {lastRecord
                ? `${isInside(lastRecord, now) ? "Estás adentro: entraste" : lastRecord.kind === "in" ? "Última entrada" : "Saliste"} ${formatWhen(lastRecord.occurredAt, now, site.site.timezone)}.`
                : "Todavía no registraste tu entrada."}{" "}
              Escaneá el QR de la entrada al llegar y al irte.
            </span>
          </div>
        </section>
      ) : null}

      {groups.map((group) => (
        <section key={group.section} className="flex flex-col gap-2">
          {group.title ? (
            <h2 className="px-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {group.title}
            </h2>
          ) : null}
          <ul className="overflow-hidden rounded-[14px] border bg-card">
            {group.items.map((item) => (
              <li key={item.key} className="border-b last:border-b-0">
                <Link
                  href={item.href}
                  className="flex h-14 items-center justify-between gap-3 px-4 text-[15px] font-medium hover:bg-muted/60"
                >
                  {item.label}
                  <span className="flex items-center gap-2">
                    <PendingHint />
                    <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <fieldset className="flex flex-col gap-2 rounded-[14px] border bg-card p-4">
        <legend className="float-left mb-1 text-sm font-semibold">Apariencia</legend>
        <ThemeToggle className="clear-both" />
        <p className="text-[13px] leading-snug text-muted-foreground">
          &quot;Sistema&quot; sigue la configuración del teléfono. El modo oscuro cansa menos la
          vista en el turno noche.
        </p>
      </fieldset>

      <form action={resetOnboardingAction}>
        <button
          type="submit"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-[14px] border bg-card text-[15px] font-medium hover:bg-muted/60"
        >
          <Lightbulb aria-hidden="true" className="size-5" />
          Volver a ver la guía
        </button>
      </form>

      <form action={signOutAction}>
        <button
          type="submit"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-[14px] border bg-card text-[15px] font-medium text-destructive hover:bg-muted/60"
        >
          <LogOut aria-hidden="true" className="size-5" />
          Cerrar sesión
        </button>
      </form>
    </div>
  );
}
