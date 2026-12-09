import { ArrowRight, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

/** Tarjeta de indicador (KPI): ícono, número y un enlace corto. */
export function KpiCard({
  icon: Icon,
  label,
  value,
  detail,
  href,
  tone = "default",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  href: Route;
  tone?: "default" | "attention";
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-3 rounded-[14px] border bg-card p-4 transition-colors hover:border-primary/60 focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none sm:p-5"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        <span
          className={
            tone === "attention"
              ? "flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-warning text-warning-foreground"
              : "flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-secondary-foreground"
          }
        >
          <Icon aria-hidden="true" className="size-[18px]" />
        </span>
      </span>
      <span className="text-[28px] leading-none font-semibold tracking-tight tabular-nums">
        {value}
      </span>
      <span className="flex items-center gap-1 text-[13px] text-muted-foreground group-hover:text-primary-ink">
        {detail}
        <ArrowRight aria-hidden="true" className="size-3.5" />
      </span>
    </Link>
  );
}
