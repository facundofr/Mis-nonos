import { ArrowRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

/** Tarjeta de enlace con título y resumen (solicitudes). */
export function SummaryLink({ href, title, text }: { href: Route; title: string; text: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between gap-3 rounded-[14px] border bg-card p-5 hover:bg-muted/60"
    >
      <span className="flex flex-col gap-0.5">
        <span className="text-base font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground">{text}</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 text-muted-foreground" />
    </Link>
  );
}
