import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { isSectionHidden } from "@/lib/navigation/hidden";

/**
 * Traspaso de turno está oculto (docs/decisions/0028): sin este layout, sus
 * pantallas seguían abriendo por la dirección aunque no estén en el menú.
 */
export default function TurnoLayout({ children }: { children: ReactNode }) {
  if (isSectionHidden("turno")) notFound();
  return children;
}
