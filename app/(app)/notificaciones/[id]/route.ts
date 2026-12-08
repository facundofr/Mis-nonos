import { and, eq } from "drizzle-orm";
import { z } from "zod";

import * as schema from "@/db/schema";
import { markRead } from "@/features/notifications/service";
import { requireAppContext } from "@/lib/auth/session";
import { getDb, withTenant } from "@/lib/db";
import { localRedirect } from "@/lib/navigation/redirect";

/** Abrir un aviso: lo marca como leído y lleva a su pantalla (solo rutas internas). */
export async function GET(_request: Request, { params }: RouteContext<"/notificaciones/[id]">) {
  const { id } = await params;
  const context = await requireAppContext();
  let link: string | null = null;
  if (z.uuid().safeParse(id).success) {
    link = await withTenant(getDb(), context.tenant, async (tx) => {
      await markRead(tx, context.user.id, [id]);
      const [row] = await tx
        .select({ link: schema.notifications.link })
        .from(schema.notifications)
        .where(
          and(
            eq(schema.notifications.id, id),
            eq(schema.notifications.recipientUserId, context.user.id),
          ),
        );
      return row?.link ?? null;
    });
  }
  // Solo rutas de la app: nunca otro dominio.
  return localRedirect(link, "/notificaciones");
}
