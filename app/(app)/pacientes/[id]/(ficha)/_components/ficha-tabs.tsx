"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { PendingHint } from "@/components/layout/pending-hint";
import { cn } from "@/lib/utils";

import type { TabKey } from "./tabs";

/**
 * Pestañas de la ficha: cada una es un enlace (?tab=…), así se comparte y se
 * vuelve. En el teléfono no entran todas: un degradado con una flecha en el
 * borde avisa que hay más para deslizar (auditoría, U4), y la pestaña
 * abierta queda siempre a la vista.
 */
export function FichaTabs({
  residentId,
  tabs,
  current,
}: {
  residentId: string;
  tabs: readonly { key: TabKey; label: string }[];
  current: TabKey;
}) {
  const navRef = useRef<HTMLElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    // La pestaña abierta, a la vista (sin mover la página: solo la fila).
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) {
      const box = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.right > box.right) nav.scrollLeft += tab.right - box.right + 32;
      else if (tab.left < box.left) nav.scrollLeft -= box.left - tab.left + 32;
    }
    const update = () =>
      setMore({
        before: nav.scrollLeft > 4,
        after: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4,
      });
    update();
    nav.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => {
      nav.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [current]);

  return (
    <div className="relative">
      <nav
        ref={navRef}
        aria-label="Secciones de la ficha"
        className="-mx-1 flex [scrollbar-width:none] gap-1 overflow-x-auto border-b px-1 [&::-webkit-scrollbar]:hidden"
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
              "relative -mb-px flex h-11 shrink-0 items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground",
              current === item.key && "border-primary-ink font-semibold text-foreground",
            )}
          >
            {item.label}
            <PendingHint variant="bar" className="inset-x-2 top-auto -bottom-0.5 h-0.5" />
          </Link>
        ))}
      </nav>
      {/* Señales de que hay más pestañas a los costados (decorativas). */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-0 bottom-px -left-2 flex w-16 items-center justify-start bg-linear-to-r from-surface from-40% to-transparent pl-2 transition-opacity",
          more.before ? "opacity-100" : "opacity-0",
        )}
      >
        <ChevronLeft className="size-5 text-muted-foreground" />
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-0 -right-2 bottom-px flex w-16 items-center justify-end bg-linear-to-l from-surface from-40% to-transparent pr-2 transition-opacity",
          more.after ? "opacity-100" : "opacity-0",
        )}
      >
        <ChevronRight className="size-5 text-muted-foreground" />
      </span>
    </div>
  );
}
