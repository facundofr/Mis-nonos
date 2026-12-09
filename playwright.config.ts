import { tmpdir } from "node:os";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

/*
 * Pruebas de punta a punta (sección 10.10 y F1-QA-03): flujos completos en
 * un teléfono emulado, contra la app y una base reales. Cada prueba crea su
 * propia residencia con datos ficticios (tests/e2e/support).
 *
 * Requisitos: corepack pnpm db:up && corepack pnpm db:migrate. La app la
 * levanta Playwright si no está corriendo.
 * - Localmente: `next dev` y el Edge instalado (sin bajar navegadores). Con
 *   E2E_BASE_URL se cambia el puerto (por ejemplo, http://localhost:3556) y
 *   con E2E_CHANNEL el navegador (por ejemplo, chrome).
 * - En CI (variable CI): el Chromium de Playwright, contra la imagen de la
 *   app que levanta el workflow (.github/workflows/ci.yml), igual que en el
 *   VPS. Las variables de la app las define el workflow.
 * - Con E2E_EXTERNAL_SERVER, Playwright no levanta ninguna app: usa la que ya
 *   atiende en E2E_BASE_URL (la imagen en la CI, o staging).
 */
const ci = Boolean(process.env.CI);
const externalServer = Boolean(process.env.E2E_EXTERNAL_SERVER);
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const server = new URL(baseURL);
const port = server.port || (server.protocol === "https:" ? "443" : "80");

// Localmente, los emails de las pruebas van al Mailpit de desarrollo
// (infra/compose/dev.yaml), que las pruebas leen en http://localhost:8025.
// Pisa lo que diga .env.local: Next.js no reemplaza las variables que ya
// vienen del entorno. En CI las define el workflow (con STARTTLS, como en
// producción).
const localMailpit = {
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  SMTP_SECURITY: "none",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  EMAIL_FROM: "Mis Nonos <avisos@prueba.test>",
};

export default defineConfig({
  testDir: "tests/e2e",
  // Localmente, fuera del proyecto: si no, el servidor de desarrollo ve los
  // archivos nuevos de cada prueba como cambios y recarga la página sin
  // parar. En CI la app no mira los archivos, y el workflow sube esta
  // carpeta y el reporte si algo falla.
  outputDir: ci ? "test-results" : path.join(tmpdir(), "residencia360-e2e"),
  forbidOnly: ci,
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: ci
    ? [["github"], ["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"]],
  use: {
    baseURL,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "movil",
      use: {
        ...devices["Pixel 7"],
        channel: process.env.E2E_CHANNEL ?? (ci ? undefined : "msedge"),
      },
    },
  ],
  webServer: externalServer
    ? undefined
    : {
        command: ci
          ? `corepack pnpm start --hostname ${server.hostname} --port ${port}`
          : `corepack pnpm dev --hostname ${server.hostname} --port ${port}`,
        url: new URL("/api/health", baseURL).href,
        env: ci ? {} : localMailpit,
        // En CI arranca siempre la app recién compilada.
        reuseExistingServer: !ci,
        timeout: 120_000,
      },
});
