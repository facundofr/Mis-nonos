import { writeFileSync } from "node:fs";

import { test } from "@playwright/test";

import { createTestOrganization, onboardAdmin } from "@/tests/e2e/support/organization";
import { admitResident } from "@/tests/e2e/support/residents";

/*
 * Preparación de la prueba de carga (docs/runbooks/prueba-de-carga.md):
 * crea una residencia ficticia con su administradora y un paciente, igual
 * que las e2e, y guarda la sesión para que k6 recorra la app con ella.
 *
 * La sesión se escribe FUERA del repositorio (CARGA_SESION) y solo vale en
 * el entorno donde se creó (staging). Nunca se corre contra producción.
 */
test("prepara una residencia ficticia y una sesión para la prueba de carga", async ({
  page,
  context,
  baseURL,
}) => {
  const out = process.env.CARGA_SESION;
  if (!out)
    throw new Error("Falta CARGA_SESION: la ruta, fuera del repo, donde guardar la sesión.");
  if (!baseURL || /mis-nonos\.facundofr\.com/.test(baseURL)) {
    throw new Error("La prueba de carga se prepara solo contra staging o desarrollo.");
  }

  const organization = await createTestOrganization("Residencia de carga");
  await onboardAdmin(page, organization);
  const residentUrl = await admitResident(page, {
    firstName: "Elena",
    lastName: "Carga",
    nationalId: "4512778",
    room: "12",
  });
  const residentId = new URL(residentUrl, baseURL).pathname.split("/")[2];

  const cookies = await context.cookies(baseURL);
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  writeFileSync(out, JSON.stringify({ cookie, residentId }), { mode: 0o600 });
});
