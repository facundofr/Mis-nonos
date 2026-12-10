import { expect, test } from "@playwright/test";

import { deriveAttendanceQrKey, signRotatingCode } from "@/features/attendance/rotating-code";

import { attendanceToken, createTestOrganization, onboardAdmin } from "./support/organization";
import {
  createUserWithoutEmail,
  firstLoginWithTemporaryPassword,
  newPhone,
} from "./support/people";

// QR de fichaje que cambia (0030), horas del mes en CSV (0025) e
// indicadores del mes (0031). Datos ficticios.

/** El código que mostraría la pantalla, con la misma clave que el servidor (BETTER_AUTH_SECRET). */
function screenCode(
  organization: { organizationId: string; siteId: string },
  token: string,
  now: Date,
) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Falta BETTER_AUTH_SECRET (el mismo que usa la app).");
  return signRotatingCode({
    key: deriveAttendanceQrKey(secret),
    organizationId: organization.organizationId,
    siteId: organization.siteId,
    token,
    now,
  });
}

test("QR en pantalla que cambia, horas en CSV e indicadores del mes", async ({ page, browser }) => {
  const organization = await createTestOrganization();
  await onboardAdmin(page, organization);
  const credentials = await createUserWithoutEmail(page, {
    name: "Marta Gómez",
    roleName: "Asistente",
  });
  const printedToken = await attendanceToken(organization.siteId);

  // Administración elige el QR que cambia: el código fijo también cambia.
  await page.goto("/configuracion/asistencia");
  await page.getByRole("radio", { name: /QR en pantalla que cambia/ }).check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText(/ahora se ficha con el QR de la pantalla/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir la pantalla del QR" })).toBeVisible();
  const token = await attendanceToken(organization.siteId);
  expect(token).not.toBe(printedToken);

  // La pantalla fija, sin sesión, muestra el QR que cambia.
  const screen = await newPhone(browser);
  await screen.goto(`/pantalla/${token}`);
  await expect(screen.getByRole("img", { name: "Código QR de fichaje" })).toBeVisible();
  await expect(screen.getByText(/El código cambia cada 30 segundos/)).toBeVisible();
  // El enlace viejo avisa que ya no vale.
  await screen.goto(`/pantalla/${printedToken}`);
  await expect(
    screen.getByRole("heading", { name: "Este enlace de la pantalla ya no vale" }),
  ).toBeVisible();

  // Marta escanea un código vigente y registra la entrada.
  const marta = await newPhone(browser);
  await firstLoginWithTemporaryPassword(marta, credentials);
  await marta.goto(`/fichar/${screenCode(organization, token, new Date())}`);
  await expect(marta.getByRole("heading", { name: "Registrá tu entrada" })).toBeVisible();
  await marta.getByRole("button", { name: "Registrar entrada" }).click();
  await expect(marta.getByText(/Entrada registrada a las \d{2}:\d{2}/)).toBeVisible();

  // Un código de hace más de un minuto ya no sirve; el QR impreso tampoco.
  await marta.goto(`/fichar/${screenCode(organization, token, new Date(Date.now() - 2 * 60_000))}`);
  await expect(marta.getByText(/El código del QR venció/)).toBeVisible();
  await expect(marta.getByRole("button", { name: /Registrar/ })).toHaveCount(0);
  await marta.goto(`/fichar/${printedToken}`);
  await expect(marta.getByText("Este código ya no vale: pedí el QR actualizado.")).toBeVisible();

  // Historial: el CSV del mes, para Excel.
  await page.goto("/fichaje/historial");
  const csvLink = page.getByRole("link", { name: "Descargar CSV" });
  await expect(csvLink).toBeVisible();
  const csvHref = (await csvLink.getAttribute("href"))!;
  const response = await page.request.get(csvHref);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["content-disposition"]).toMatch(
    /attachment; filename="horas-\d{4}-\d{2}\.csv"/,
  );
  const csv = await response.text();
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain("Persona;01/");
  expect(csv).toMatch(/\r\nMarta Gómez;/);

  // Indicadores del mes, desde "Más".
  await page.goto("/mas");
  await page.getByRole("link", { name: "Indicadores", exact: true }).click();
  await expect(page).toHaveURL(/\/indicadores$/);
  await expect(page.getByRole("heading", { name: "Indicadores", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Resumen del mes" })).toContainText(
    "1 persona fichó",
  );
  await expect(page.getByRole("heading", { name: "Evoluciones por especialidad" })).toBeVisible();

  // Marta no ve los indicadores ni descarga el CSV.
  await marta.goto("/mas");
  await expect(marta.getByRole("link", { name: "Indicadores", exact: true })).toHaveCount(0);
  const denied = await marta.goto("/indicadores");
  expect(denied?.url()).toMatch(/sin-permiso/);
  const forbidden = await marta.request.get(csvHref);
  expect(forbidden.status()).toBe(403);
});
