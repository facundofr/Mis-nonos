import { describe, expect, it } from "vitest";

import { localRedirect } from "@/lib/navigation/redirect";

describe("localRedirect", () => {
  it("redirige con Location relativa, sin el host interno del contenedor", () => {
    const response = localRedirect("/pacientes/123?tab=actividad", "/notificaciones");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/pacientes/123?tab=actividad");
  });

  it.each([
    null,
    undefined,
    "",
    "https://otro.sitio/robar",
    "//otro.sitio",
    "/\\otro.sitio",
    "pacientes",
    "/ok\nSet-Cookie: x=1",
  ])("manda %j al destino por defecto", (path) => {
    expect(localRedirect(path, "/notificaciones").headers.get("location")).toBe("/notificaciones");
  });
});
