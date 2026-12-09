import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createTestOrganization, onboardAdmin } from "./support/organization";
import { admitResident } from "./support/residents";

// Accesibilidad automatizada (E17, docs/decisions/0029): axe-core revisa las
// pantallas principales y no tiene que encontrar ninguna violación seria ni
// crítica. Las reglas que se apagan por un problema conocido de la app
// llevan su TODO(frontend) y se vuelven a prender cuando se corrija.

interface Exceptions {
  /** Reglas de axe que se apagan en esta pantalla. */
  disableRules?: string[];
  /** Selectores CSS que axe no revisa en esta pantalla. */
  exclude?: string[];
}

async function expectNoSeriousViolations(page: Page, screen: string, exceptions: Exceptions = {}) {
  let builder = new AxeBuilder({ page });
  if (exceptions.disableRules?.length) builder = builder.disableRules(exceptions.disableRules);
  for (const selector of exceptions.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.help} → ${violation.nodes
          .map((node) => node.target.join(" "))
          .join(" | ")}`,
    );
  expect(serious, `Violaciones serias o críticas en ${screen}`).toEqual([]);
}

test("ingreso, Inicio, ficha del paciente y Evoluciones sin violaciones serias de accesibilidad", async ({
  page,
}) => {
  // Varias pantallas y un ingreso de paciente: lleva más que una prueba común.
  test.slow();

  // Ingreso (sin sesión).
  await page.goto("/ingresar");
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  await expectNoSeriousViolations(page, "Ingreso");

  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);
  const ficha = await admitResident(page, {
    firstName: "Elena",
    lastName: "Ramírez",
    nationalId: "4512778",
    room: "12",
  });

  // Inicio de Administración, con un paciente.
  await page.goto("/inicio");
  await expect(page.getByRole("heading", { name: /^Buen(os|as) / })).toBeVisible();
  await expectNoSeriousViolations(page, "Inicio", {
    // TODO(frontend): link-in-text-block (serious). En "Actividad reciente"
    // (app/(app)/inicio/page.tsx), el nombre del paciente es un enlace dentro
    // del texto que solo se distingue por el color: subrayarlo siempre (no
    // solo al pasar el mouse) o darle 3:1 de contraste con el texto. Al
    // corregirlo, sacar esta excepción.
    exclude: ['[aria-labelledby="actividad"] a[href^="/pacientes/"]'],
  });

  // Ficha del paciente.
  await page.goto(ficha);
  await expect(page.getByRole("heading", { name: /Elena Ramírez/ }).first()).toBeVisible();
  await expectNoSeriousViolations(page, "Ficha del paciente");

  // Evoluciones: para Administración, el resumen de la semana por especialidad
  // y la ronda de una especialidad (la lista que el profesional recorre).
  await page.goto("/evoluciones");
  await expect(page.getByRole("heading", { name: /^Evoluciones/, level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page, "Evoluciones");

  await page.goto("/especialidades");
  await page.getByRole("link", { name: /Kinesiología/ }).click();
  await expect(page).toHaveURL(/\/especialidades\/[0-9a-f-]+$/);
  const specialtyId = new URL(page.url()).pathname.split("/").pop()!;
  await page.goto(`/evoluciones?especialidad=${specialtyId}`);
  await expect(page.getByRole("heading", { name: /falta esta semana/ })).toBeVisible();
  await expectNoSeriousViolations(page, "Ronda de Evoluciones");
});
