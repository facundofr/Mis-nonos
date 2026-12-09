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

/** Lista de "Tareas del turno": cada una lleva a donde se resuelve (o "nada por ahora"). */
export function TaskList({ items, more }: { items: TaskItem[]; more?: ReactNode }) {
  if (items.length === 0) {
    return <p className="px-5 py-3.5 text-sm text-muted-foreground">Nada por ahora.</p>;
  }
  return (
    <>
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
      {more ? <p className="border-t px-5 py-3 text-[13px] text-muted-foreground">{more}</p> : null}
    </>
  );
}
