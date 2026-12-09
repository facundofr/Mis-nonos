import { defineConfig } from "@playwright/test";

import base from "../../playwright.config";

/*
 * Solo la preparación de la prueba de carga (preparar-sesion.setup.ts),
 * contra una app que ya está corriendo (E2E_BASE_URL, normalmente staging).
 */
export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "*.setup.ts",
  webServer: undefined,
});
