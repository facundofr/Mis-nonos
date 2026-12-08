import { expect, test } from "@playwright/test";

import {
  activateTwoFactor,
  createTestOrganization,
  makeMaster,
  onboardAdmin,
} from "./support/organization";
import {
  createUserWithoutEmail,
  firstLoginWithTemporaryPassword,
  newPhone,
} from "./support/people";

// Secciones ocultas y visibles (docs/decisions/0023 y 0028). Datos ficticios.

test("Traspaso de turno está oculto: no abre por su dirección aun con sesión", async ({ page }) => {
  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);

  // Administración tiene los permisos del traspaso; igual no se abre.
  for (const path of ["/turno", "/turno/historial"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
  // Tampoco aparece en la barra del teléfono ni en Inicio.
  await page.goto("/inicio");
  const tabs = page.getByRole("navigation", { name: "Navegación principal" });
  await expect(tabs.getByRole("link", { name: "Inicio" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Turno" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Traspaso de turno|Entregar turno/ })).toHaveCount(0);
});

test("el Master ve Especialidades en la navegación", async ({ page, browser }) => {
  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);
  const credentials = await createUserWithoutEmail(page, {
    name: "Rosa Quiroga",
    roleName: "Administración",
  });
  await makeMaster(credentials.username);

  // El Master entra desde su teléfono y activa el 2FA, como Administración.
  const master = await newPhone(browser);
  await firstLoginWithTemporaryPassword(master, credentials);
  await activateTwoFactor(master);

  // En el teléfono, Especialidades está en "Más", en el bloque Cuidado.
  await master.goto("/mas");
  await expect(master.getByRole("heading", { name: "Más" })).toBeVisible();
  const specialties = master.getByRole("link", { name: "Especialidades" });
  await expect(specialties).toBeVisible();
  await specialties.click();
  await expect(master).toHaveURL(/\/especialidades$/);
  await expect(master.getByRole("heading", { name: "Especialidades", level: 1 })).toBeVisible();
});
