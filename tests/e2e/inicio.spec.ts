import { expect, test } from "@playwright/test";

import { isSectionHidden } from "@/lib/navigation/hidden";

import { createTestOrganization, onboardAdmin } from "./support/organization";
import {
  createUserWithoutEmail,
  firstLoginWithTemporaryPassword,
  newPhone,
} from "./support/people";
import { admitResident } from "./support/residents";

// Etapa 3.6: Inicio de personal y de Dirección (F1-DIR-01). Datos ficticios.

test("Inicio: el personal ve sus tareas; Administración, además, legajos y actividad", async ({
  page,
  browser,
}) => {
  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);
  await admitResident(page, {
    firstName: "Elena",
    lastName: "Ramírez",
    nationalId: "4512778",
    room: "12",
  });
  const martaCredentials = await createUserWithoutEmail(page, {
    name: "Marta Gómez",
    roleName: "Profesional",
  });

  const marta = await newPhone(browser);
  await firstLoginWithTemporaryPassword(marta, martaCredentials);
  await marta.goto("/inicio");
  const tareas = marta.getByRole("region", { name: "Tareas del turno" });
  await expect(tareas).toBeVisible();
  // El texto nombra solo lo que se ve: mientras el traspaso de turno esté
  // oculto (docs/decisions/0028), no lo menciona.
  await expect(tareas).toContainText("emergencias en curso");
  if (isSectionHidden("turno")) await expect(tareas).not.toContainText(/entrega del turno/);
  await expect(marta.getByRole("heading", { name: "Novedades recientes" })).toHaveCount(0);
  await expect(marta.getByRole("link", { name: "Nueva novedad" })).toHaveCount(0);
  await expect(marta.getByRole("link", { name: /Pacientes activos\s*1/ })).toBeVisible();
  await expect(marta.getByRole("heading", { name: "Actividad reciente" })).toHaveCount(0);
  await expect(marta.getByRole("heading", { name: "Documentos faltantes" })).toHaveCount(0);

  await page.goto("/inicio");
  const faltantes = page.getByRole("region", { name: "Documentos faltantes" });
  await expect(faltantes.getByRole("link", { name: /Elena Ramírez/ })).toBeVisible();
  // La actividad va plegada (no pide acción): se abre con "Ver los últimos…".
  const actividad = page.getByRole("region", { name: "Actividad reciente" });
  await expect(actividad.getByText(/confirmó el ingreso/)).toBeHidden();
  await actividad.getByText(/^Ver (el último cambio|los últimos \d+ cambios)$/).click();
  await expect(actividad.getByText(/confirmó el ingreso/)).toBeVisible();
});
