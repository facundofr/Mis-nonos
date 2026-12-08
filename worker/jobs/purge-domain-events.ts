import { sql } from "drizzle-orm";

import type { Database } from "@/lib/db/client";

/**
 * Días que se conservan los eventos de dominio ya procesados (B6 de la
 * auditoría, docs/decisions/0028). Alcanza para investigar un aviso que no
 * llegó; la función de la base nunca borra menos de 30 días.
 */
export const DOMAIN_EVENT_RETENTION_DAYS = 90;

/**
 * Borra los eventos procesados hace más de 90 días. Los pendientes no se
 * tocan nunca. Lo hace una función de la base que solo puede ejecutar el rol
 * del worker (migración 0045): la app no tiene DELETE.
 */
export async function purgeProcessedDomainEvents(workerDb: Database): Promise<number> {
  const result = await workerDb.execute<{ deleted: number }>(
    sql`select app.purge_processed_domain_events(${DOMAIN_EVENT_RETENTION_DAYS}) as deleted`,
  );
  return result.rows[0]?.deleted ?? 0;
}
