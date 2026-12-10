import { sql } from "drizzle-orm";

import type { Database } from "@/lib/db/client";

import { TOKEN_PATTERN } from "./rules";
import type { AttendanceQrMode } from "./rotating-code";

/*
 * Pantalla fija del fichaje (/pantalla/<código>, docs/decisions/0020 y 0030).
 * No tiene sesión: averigua la sede y el modo del QR con
 * app.attendance_kiosk_site (migración 0052), con el rol sin login
 * r360_public, como el formulario público (features/public-intake). No lee
 * ninguna tabla.
 */

export interface KioskSite {
  organizationId: string;
  siteId: string;
  qrMode: AttendanceQrMode;
}

/** La sede de este código de pantalla, o null si el código no es el vigente. */
export async function findKioskSite(db: Database, token: string): Promise<KioskSite | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  return db.transaction(async (tx) => {
    // SET LOCAL: vale solo en esta transacción; la conexión vuelve al pool
    // con el rol de la app.
    await tx.execute(sql`set local role r360_public`);
    const result = await tx.execute<{
      organization_id: string;
      site_id: string;
      qr_mode: string;
    }>(sql`select * from app.attendance_kiosk_site(${token})`);
    const row = result.rows[0];
    if (!row) return null;
    return {
      organizationId: row.organization_id,
      siteId: row.site_id,
      qrMode: row.qr_mode === "rotating" ? "rotating" : "printed",
    };
  });
}
