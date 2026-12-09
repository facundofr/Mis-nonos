import type { Route } from "next";
import Link from "next/link";

import { cn } from "@/lib/utils";

import type { TabKey } from "./tabs";

/** Pestañas de la ficha: cada una es un enlace (?tab=…), así se comparte y se vuelve. */
export function FichaTabs({
  residentId,
  tabs,
  current,
}: {
  residentId: string;
  tabs: readonly { key: TabKey; label: string }[];
  current: TabKey;
}) {
  return (
    <nav
      aria-label="Secciones de la ficha"
      className="-mx-1 flex gap-1 overflow-x-auto border-b px-1"
    >
      {tabs.map((item) => (
        <Link
          key={item.key}
          href={
            (item.key === "resumen"
              ? `/pacientes/${residentId}`
              : `/pacientes/${residentId}?tab=${item.key}`) as Route
          }
          aria-current={current === item.key ? "page" : undefined}
          className={cn(
            "-mb-px flex h-11 shrink-0 items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground",
            current === item.key && "border-primary-ink font-semibold text-foreground",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
