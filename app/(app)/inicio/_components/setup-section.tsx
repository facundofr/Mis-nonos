import { SETUP_CATALOGS_KEY } from "@/features/onboarding/content";
import { setupProgress } from "@/features/onboarding/service";
import { inTenant } from "@/lib/actions";

import { SetupChecklist } from "../../guia/setup-checklist";
import type { HomeContext } from "./home-context";

/** "Puesta en marcha" de Administración (onboarding), con los datos reales. */
export async function SetupSection({
  home,
  seen,
}: {
  home: HomeContext;
  seen: ReadonlySet<string>;
}) {
  const { context, site } = home;
  const progress = await inTenant(context, (tx) =>
    setupProgress(tx, context.tenant.organizationId, site, seen, SETUP_CATALOGS_KEY),
  );
  return <SetupChecklist progress={progress} />;
}
