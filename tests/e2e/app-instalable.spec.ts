import { readdirSync } from "node:fs";

import { expect, test } from "@playwright/test";

// App instalable (F4 de la auditoría, docs/decisions/0028): el navegador pide
// el manifest y los íconos sin cookies, así que tienen que responder sin
// sesión. Sin datos de pacientes.

test("el manifest responde sin sesión, abre en Inicio y sus íconos existen", async ({
  request,
}) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/manifest+json");

  const manifest = (await response.json()) as {
    name?: string;
    start_url?: string;
    icons?: { src: string; sizes: string; type: string }[];
  };
  expect(manifest.name).toBeTruthy();
  expect(manifest.start_url).toBe("/inicio");

  // Los tres íconos son los de public/icons/, ni más ni menos.
  const files = readdirSync("public/icons").filter((file) => file.endsWith(".png"));
  expect(files).toHaveLength(3);
  const icons = manifest.icons ?? [];
  expect(icons.map((icon) => icon.src).sort()).toEqual(
    files.map((file) => `/icons/${file}`).sort(),
  );

  for (const icon of icons) {
    const image = await request.get(icon.src);
    expect(image.status(), icon.src).toBe(200);
    expect(image.headers()["content-type"], icon.src).toBe("image/png");
  }
});
