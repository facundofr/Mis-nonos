import { ChevronDown, Lightbulb, X } from "lucide-react";

import { TIPS, tipKey, type TipKey } from "@/features/onboarding/content";
import { getSeenOnboarding } from "@/features/onboarding/server";
import type { AppContext } from "@/lib/auth/session";

import { dismissTipAction } from "./actions";

/**
 * Consejo de la primera vez en una pantalla (onboarding). Compacto, para no
 * tapar el contenido (auditoría, U3): una línea con el título y "Ver más"
 * para leerlo entero. Desaparece con "Entendido" y no vuelve, salvo "Volver
 * a ver la guía".
 */
export async function PageTip({ context, tip }: { context: AppContext; tip: TipKey }) {
  const seen = await getSeenOnboarding(context);
  if (seen.has(tipKey(tip))) return null;
  const { title, body } = TIPS[tip];
  return (
    <aside
      aria-label="Consejo"
      className="flex items-start rounded-[14px] border border-primary-ink/25 bg-secondary text-secondary-foreground"
    >
      <details className="group min-w-0 flex-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-[14px] py-2 pr-1 pl-3.5 focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <Lightbulb aria-hidden="true" className="size-[18px] shrink-0" />
          <span className="min-w-0 flex-1 text-sm leading-snug font-semibold">{title}</span>
          <span className="flex shrink-0 items-center gap-0.5 text-sm font-medium underline-offset-4 group-hover:underline">
            <span className="group-open:hidden">Ver más</span>
            <span className="hidden group-open:inline">Ver menos</span>
            <ChevronDown
              aria-hidden="true"
              className="size-4 transition-transform group-open:rotate-180"
            />
          </span>
        </summary>
        <p className="pr-2 pb-3 pl-[2.625rem] text-sm leading-relaxed">{body}</p>
      </details>
      <form action={dismissTipAction.bind(null, tip)}>
        <button
          type="submit"
          aria-label="Entendido"
          title="Entendido: no mostrar más"
          className="flex size-11 shrink-0 items-center justify-center rounded-[14px] focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
        >
          <X aria-hidden="true" className="size-[18px]" />
        </button>
      </form>
    </aside>
  );
}
