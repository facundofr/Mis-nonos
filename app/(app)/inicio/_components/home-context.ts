import "server-only";

import type { MySpecialty } from "@/features/care/queries";
import type { SiteRow } from "@/features/organizations/queries";
import type { AppContext } from "@/lib/auth/session";
import type { PermissionKey } from "@/lib/auth/permissions";
import type { ShiftOccurrence } from "@/lib/time/shifts";

/**
 * Lo que la página de Inicio ya resolvió (sesión, permisos, sede y semana)
 * y le pasa a cada bloque. Cada bloque hace su propia consulta, dentro de
 * withTenant, y llega cuando está (Suspense).
 */
export interface HomeContext {
  context: AppContext;
  permissions: ReadonlySet<PermissionKey>;
  site: SiteRow;
  current: ShiftOccurrence | null;
  /** Hoy en la sede (AAAA-MM-DD). */
  today: string;
  now: Date;
  /** Lunes 00:00 de esta semana, en la hora de la sede (docs/decisions/0026). */
  weekStart: Date;
  weekLabel: string;
  /** La especialidad del Profesional; null para los demás. */
  specialty: MySpecialty | null;
  /** Traspaso de turno visible y con permiso (oculto: docs/decisions/0028). */
  canHandover: boolean;
}
