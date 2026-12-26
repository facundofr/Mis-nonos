import { expect, test, type Page } from "@playwright/test";

import { createTestOrganization, onboardAdmin } from "./support/organization";
import {
  createUserWithoutEmail,
  firstLoginWithTemporaryPassword,
  newPhone,
} from "./support/people";
import { admitResident } from "./support/residents";

// Evoluciones de los profesionales (docs/decisions/0026): la ronda de la
// semana en el teléfono, la pestaña de la ficha y el resumen de
// Administración. Datos ficticios.

/** Capturas para revisar a mano: E2E_SHOTS=/ruta corepack pnpm test:e2e. */
async function shot(page: Page, name: string) {
  const directory = process.env.E2E_SHOTS;
  if (directory) await page.screenshot({ path: `${directory}/${name}.png`, fullPage: true });
}

const residentIdOf = (url: string) => /\/pacientes\/([0-9a-f-]+)/.exec(url)?.[1] ?? "";

test("un kinesiólogo hace su ronda, la psicóloga la lee y Administración ve el resumen", async ({
  page,
  browser,
}) => {
  // Tres personas en tres teléfonos: lleva más que una prueba común.
  test.slow();
  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);
  const elena = residentIdOf(
    await admitResident(page, {
      firstName: "Elena",
      lastName: "Ramírez",
      nationalId: "4512778",
      room: "12",
    }),
  );
  await admitResident(page, {
    firstName: "Héctor",
    lastName: "Benítez",
    nationalId: "5111222",
    room: "7",
  });
  const kineCredentials = await createUserWithoutEmail(page, {
    name: "Pablo Díaz",
    roleName: "Profesional",
    specialty: "Kinesiología",
    profession: "Kinesiólogo",
  });
  const psicoCredentials = await createUserWithoutEmail(page, {
    name: "Sofía Paz",
    roleName: "Profesional",
    specialty: "Psicología",
    profession: "Psicóloga",
  });
  await expect(page.getByText("Evoluciona en Psicología")).toBeVisible();

  // El kinesiólogo entra desde el teléfono: Inicio le muestra su ronda.
  const kine = await newPhone(browser);
  await firstLoginWithTemporaryPassword(kine, kineCredentials);
  await kine.goto("/inicio");
  const ronda = kine.getByRole("region", { name: "Tu ronda de Kinesiología" });
  await expect(ronda.getByText("0/2")).toBeVisible();
  await shot(kine, "1-inicio-profesional");
  await ronda.getByRole("link", { name: "Empezar la ronda" }).click();

  await expect(kine.getByRole("heading", { name: /Te faltan esta semana/ })).toContainText("(2)");
  await shot(kine, "2-ronda");
  await kine.getByRole("link", { name: /Elena Ramírez/ }).click();
  await expect(kine.getByRole("heading", { name: "Evolucionar" })).toBeVisible();
  await expect(
    kine.getByText("Es la primera evolución de Kinesiología de Elena Ramírez."),
  ).toBeVisible();
  await kine.getByRole("button", { name: "Guardar evolución" }).click();
  await expect(kine.getByText("Escribí la evolución.")).toBeVisible();
  await kine
    .getByLabel(/^Evolución de Kinesiología/)
    .fill("Camina con andador. Se trabajó equilibrio y marcha en el pasillo, 15 minutos.");
  await kine.getByLabel("Indicaciones").fill("Caminata asistida después del almuerzo.");
  await shot(kine, "3-evolucionar");
  await kine.getByRole("button", { name: "Guardar evolución" }).click();

  await expect(kine.getByText("Evolución de Elena Ramírez guardada.")).toBeVisible();
  await shot(kine, "4-guardada-siguiente");
  await kine.getByRole("link", { name: "Siguiente: Héctor Benítez · Hab. 7" }).click();
  await kine.getByLabel(/^Evolución de Kinesiología/).fill("Dolor lumbar leve. Movilidad pasiva.");
  // Una tarea sin salir de la evolución (R4): lo escrito no se pierde.
  await kine.locator("summary", { hasText: "Crear una tarea para Héctor Benítez" }).click();
  await kine.getByLabel("Qué hay que hacer").fill("Calor local en la zona lumbar");
  await kine.getByLabel("Quién la hace").selectOption({ label: "Asistente" });
  await kine.getByRole("button", { name: "Crear tarea" }).click();
  await expect(
    kine.getByText("Tarea creada: le aparece a quien la hace en «Tareas del turno»."),
  ).toBeVisible();
  await expect(kine.getByLabel("Qué hay que hacer")).toHaveValue("");
  await expect(kine.getByLabel(/^Evolución de Kinesiología/)).toHaveValue(
    "Dolor lumbar leve. Movilidad pasiva.",
  );
  await kine.getByRole("button", { name: "Guardar evolución" }).click();
  await expect(kine.getByText("No te falta nadie esta semana. ¡Ronda completa!")).toBeVisible();
  await expect(kine.getByRole("heading", { name: /Ya evolucionados/ })).toContainText("(2)");
  await shot(kine, "5-ronda-completa");

  // La psicóloga lee la evolución de kinesiología en la ficha; no la puede anular.
  const psico = await newPhone(browser);
  await firstLoginWithTemporaryPassword(psico, psicoCredentials);
  await psico.goto(`/pacientes/${elena}?tab=evoluciones`);
  await expect(psico.getByText(/Se trabajó equilibrio y marcha/)).toBeVisible();
  await expect(psico.getByText("Pablo Díaz · Kinesiólogo")).toBeVisible();
  await expect(psico.getByRole("link", { name: "Evolucionar" })).toBeVisible();
  await shot(psico, "6-ficha-evoluciones");
  await psico.getByRole("link", { name: "Ver detalle" }).click();
  await expect(psico.getByRole("heading", { name: /Kinesiología · Elena Ramírez/ })).toBeVisible();
  await expect(psico.getByText(/Anular la evolución/)).toHaveCount(0);

  // El kinesiólogo sí puede anular la suya.
  await kine.goto(`/pacientes/${elena}?tab=evoluciones`);
  await kine.getByRole("link", { name: "Ver detalle" }).click();
  await expect(kine.getByText("¿Hay un error? Anular la evolución")).toBeVisible();

  // Administración: el resumen de la semana por especialidad.
  await page.goto("/inicio");
  const semana = page.getByRole("region", { name: "Evoluciones de la semana" });
  await expect(semana.getByRole("link", { name: /Kinesiología\s*2\/2/ })).toBeVisible();
  await expect(semana.getByRole("link", { name: /Psicología\s*0\/2/ })).toBeVisible();
  await shot(page, "7-inicio-administracion");
  await semana.getByRole("link", { name: /Psicología/ }).click();
  await expect(page.getByRole("heading", { name: /Les falta esta semana/ })).toContainText("(2)");
  await expect(page.getByText(/Sofía Paz · Semana del lunes/)).toBeVisible();
  await shot(page, "8-resumen-psicologia");
});
