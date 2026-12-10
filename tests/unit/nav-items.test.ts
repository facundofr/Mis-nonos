import { describe, expect, it } from "vitest";

import { NAV_ITEMS, visibleNavItems } from "@/components/layout/nav-items";
import { rolePermissionPairs, type PermissionKey } from "@/lib/auth/permissions";

/** Los permisos de un rol de sistema, según la matriz. */
function permissionsOf(role: string): Set<PermissionKey> {
  return new Set(
    rolePermissionPairs()
      .filter((pair) => pair.role === role)
      .map((pair) => pair.permission),
  );
}

const keys = (role: string) => visibleNavItems(permissionsOf(role)).map((item) => item.key);

describe("navegación", () => {
  it("no repite claves ni direcciones", () => {
    expect(new Set(NAV_ITEMS.map((item) => item.key)).size).toBe(NAV_ITEMS.length);
    expect(new Set(NAV_ITEMS.map((item) => item.href)).size).toBe(NAV_ITEMS.length);
  });

  // Indicadores (B5, docs/decisions/0031) va en NAV_ITEMS: así está en el menú
  // lateral de escritorio y en "Más" del teléfono, solo con reports.read.
  it("muestra Indicadores a Master y Administración, en el menú y en Más", () => {
    for (const role of ["master", "admin"]) {
      expect(keys(role)).toContain("indicadores");
    }
    const item = NAV_ITEMS.find((entry) => entry.key === "indicadores");
    expect(item).toMatchObject({ href: "/indicadores", mobile: "more", anyOf: ["reports.read"] });
  });

  it("no muestra Indicadores a Profesional ni a Asistente", () => {
    for (const role of ["profesional", "asistente"]) {
      expect(keys(role)).not.toContain("indicadores");
    }
  });

  it("no muestra las secciones ocultas aunque haya permiso", () => {
    expect(keys("master")).not.toContain("turno");
  });
});
