import { and, eq } from "drizzle-orm";

import * as schema from "@/db/schema";
import type { Database } from "@/lib/db/client";
import { withSystemTenant } from "@/lib/db/tenant";
import { deliverEmail } from "@/lib/email/senders";
import { admissionRequestReceivedEmail } from "@/lib/email/templates";
import type { parseServerEnv } from "@/lib/env/schema";
import type { DomainEventJobData } from "@/lib/jobs/queues";

import { workerEmailSender } from "../email";

/**
 * Acuse a la familia (DC-16): solo para solicitudes del formulario público
 * que dejaron un email. Genérico, sin datos del futuro residente. Las
 * cargadas a mano por el personal no generan email.
 */
export async function sendAdmissionRequestReceipt(
  appDb: Database,
  env: ReturnType<typeof parseServerEnv>,
  data: DomainEventJobData,
): Promise<boolean> {
  if (data.payload.origin !== "landing" || !data.entityId) return false;
  const requestId = data.entityId;
  const [found] = await withSystemTenant(appDb, data.organizationId, (tx) =>
    tx
      .select({ email: schema.admissionRequests.responsibleEmail, siteName: schema.sites.name })
      .from(schema.admissionRequests)
      .innerJoin(schema.sites, eq(schema.sites.id, schema.admissionRequests.siteId))
      .where(
        and(
          eq(schema.admissionRequests.id, requestId),
          eq(schema.admissionRequests.origin, "landing"),
        ),
      ),
  );
  if (!found?.email) return false;
  return deliverEmail(
    workerEmailSender(env),
    admissionRequestReceivedEmail({ to: found.email, siteName: found.siteName }),
  );
}
