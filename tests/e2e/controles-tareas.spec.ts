import { expect, test } from "@playwright/test";

import { createTestOrganization, onboardAdmin } from "./support/organization";
import { admitResident } from "./support/residents";

// Controles, alertas y tareas (B2, A4 y B4 del roadmap; docs/decisions 0033,
// 0034 y 0036): un control fuera de rango dispara una alerta (la crea el
// worker) que Administración ve en Inicio y revisa; después crea una tarea
// para sí misma, la marca hecha, la deshace (0038) y la vuelve a marcar.
// Necesita el worker corriendo. Datos ficticios.

const residentIdOf = (url: string) => /\/pacientes\/([0-9a-f-]+)/.exec(url)?.[1] ?? "";

test("un control fuera de rango avisa en Inicio; una tarea se crea y se marca hecha", async ({
  page,
}) => {
  test.slow();
  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);
  const ficha = await admitResident(page, {
    firstName: "Elena",
    lastName: "Ramírez",
    nationalId: "4512778",
    room: "12",
  });
  const residentId = residentIdOf(ficha);

  // Control con fiebre y saturación baja desde la pestaña Controles.
  await page.goto(`/pacientes/${residentId}?tab=controles`);
  await page.getByLabel("Temperatura (°C)").fill("38,6");
  await page.getByLabel("Saturación (%)").fill("89");
  await page.getByRole("button", { name: "Guardar control" }).click();
  await expect(
    page.getByText("Control guardado, con valores fuera de lo esperable:"),
  ).toBeVisible();
  await expect(page.getByText(/Temperatura alta \(38,6 °C/)).toBeVisible();

  // La alerta la crea el worker: aparece en «Tareas del turno» de Inicio.
  const alert = page.getByRole("link", { name: /Control fuera de rango · Elena Ramírez/ });
  await expect
    .poll(
      async () => {
        await page.goto("/inicio");
        return alert.count();
      },
      { timeout: 45_000, intervals: [1_000, 2_000, 3_000] },
    )
    .toBeGreaterThan(0);
  // Y el aviso en la app, sin datos de salud.
  await page.goto("/notificaciones");
  await expect(page.getByText("Nueva alerta del cuidado")).toBeVisible();
  await expect(page.getByText("Revisá la alerta de Elena Ramírez.")).toBeVisible();

  // Desde Inicio, a la alerta en Controles: se marca como revisada.
  await page.goto("/inicio");
  await alert.click();
  await expect(page).toHaveURL(new RegExp(`/pacientes/${residentId}/controles`));
  const alerts = page.getByRole("region", { name: "Alertas" });
  await expect(alerts.getByText("Abierta", { exact: true })).toBeVisible();
  await expect(alerts.getByText(/Saturación de oxígeno baja \(89 %/)).toBeVisible();
  await alerts.locator("summary", { hasText: "Marcar como revisada" }).click();
  await alerts.getByLabel("¿Qué se hizo? (opcional)").fill("Se avisó al médico de guardia");
  await alerts.getByRole("button", { name: "Marcar como revisada" }).click();
  await expect(page.getByText("Alerta marcada como revisada.")).toBeVisible();
  await expect(alerts.getByText("Revisada", { exact: true })).toBeVisible();
  await page.goto("/inicio");
  await expect(alert).toHaveCount(0);

  // Una tarea para hoy, de Administración (la persona), sin turno.
  await page.goto(`/pacientes/${residentId}?tab=tareas`);
  await page.getByLabel("Qué hay que hacer").fill("Cambiar de posición");
  await page.getByLabel("Cada cuánto").selectOption({ label: "Todos los días" });
  await page.getByLabel("Quién la hace").selectOption({ label: "Laura Pereyra · Administración" });
  await page.getByRole("button", { name: "Crear tarea" }).click();
  await expect(page.getByText(/Tarea creada/)).toBeVisible();
  await expect(page.getByText("Todos los días · Laura Pereyra")).toBeVisible();

  // Aparece en «Tareas del turno» y lleva a la ficha, donde se marca hecha.
  await page.goto("/inicio");
  const task = page.getByRole("link", { name: /Cambiar de posición · Elena Ramírez/ });
  await expect(task).toBeVisible();
  await task.click();
  await page.getByRole("button", { name: "Marcar hecha: Cambiar de posición" }).click();
  await expect(page.getByText("Tarea marcada como hecha.")).toBeVisible();
  await expect(page.getByText("Hecha", { exact: true })).toBeVisible();
  await expect(page.getByText(/por Laura Pereyra a las/)).toBeVisible();

  // Si fue un error, se deshace (0038): vuelve a estar para hacer, también en Inicio.
  await page.getByRole("button", { name: "Deshacer «hecha»: Cambiar de posición" }).click();
  await expect(page.getByText("Listo: la tarea vuelve a estar para hacer.")).toBeVisible();
  await page.goto("/inicio");
  await expect(task).toBeVisible();
  await task.click();
  await page.getByRole("button", { name: "Marcar hecha: Cambiar de posición" }).click();
  await expect(page.getByText("Tarea marcada como hecha.")).toBeVisible();

  // Hecha hoy: ya no pide acción.
  await page.goto("/inicio");
  await expect(task).toHaveCount(0);
});
