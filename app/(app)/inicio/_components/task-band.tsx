import { ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

export interface TaskItem {
  key: string;
  href: Route;
  title: ReactNode;
  meta: string;
  urgent?: boolean;
}

/** Una franja de "Tareas del turno": título, cantidad y la lista (o "nada por ahora"). */
export function TaskBand({
  title,
  hint,
  items,
}: {
  title: string;
  hint: string;
  items: TaskItem[];
}) {
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 bg-muted/50 px-5 py-2.5">
        <span className="flex items-baseline gap-2">
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
        <span className="min-w-6 rounded-full bg-card px-2 py-0.5 text-center text-xs font-semibold tabular-nums ring-1 ring-border">
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-3.5 text-sm text-muted-foreground">Nada por ahora.</p>
      ) : (
        <ul className="divide-y">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="flex items-start gap-3 px-5 py-3 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
              >
                <span
                  aria-hidden="true"
                  className={
                    item.urgent
                      ? "mt-1.5 size-2 shrink-0 rounded-full bg-destructive"
                      : "mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                  }
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="line-clamp-2 text-[15px]">{item.title}</span>
                  <span className="text-[13px] text-muted-foreground">{item.meta}</span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
