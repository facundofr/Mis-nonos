import { describe, expect, it } from "vitest";

import { TIPS, WELCOME_STEPS, welcomeStepsFor } from "@/features/onboarding/content";
import { rolePermissionPairs, type PermissionKey } from "@/lib/auth/permissions";

/** Los permisos de un rol de sistema, según la matriz. */
function permissionsOf(role: string): Set<PermissionKey> {
  return new Set(
    rolePermissionPairs()
      .filter((pair) => pair.role === role)
      .map((pair) => pair.permission),
  );
}

const stepsOf = (role: string) => welcomeStepsFor(permissionsOf(role)).map((step) => step.key);

describe("guía de bienvenida", () => {
  it("no repite claves", () => {
    expect(new Set(WELCOME_STEPS.map((step) => step.key)).size).toBe(WELCOME_STEPS.length);
  });

  // Asistente solo marca tareas y ficha (0036): la guía le cuenta eso y nada más.
  it("a Asistente le muestra las tareas del turno y el fichaje", () => {
    expect(stepsOf("asistente")).toEqual([
      "inicio",
      "pacientes",
      "tareas",
      "fichaje",
      "privacidad",
    ]);
  });

  it("a Profesional le muestra controles y tareas en un solo paso", () => {
    const steps = stepsOf("profesional");
    expect(steps).toEqual(expect.arrayContaining(["evoluciones", "controles", "fichaje"]));
    expect(steps).not.toContain("tareas");
    expect(steps).not.toContain("configuracion");
  });

  it("a Administración le muestra todo lo suyo, sin la sección oculta", () => {
    expect(stepsOf("admin")).toEqual([
      "inicio",
      "pacientes",
      "evoluciones",
      "controles",
      "fichaje",
      "ingresos",
      "actividad",
      "configuracion",
      "privacidad",
    ]);
  });

  it("cada paso con permisos nombra permisos de la matriz", () => {
    const known = new Set(rolePermissionPairs().map((pair) => pair.permission));
    for (const step of WELCOME_STEPS) {
      for (const permission of [...(step.anyOf ?? []), ...(step.noneOf ?? [])]) {
        expect(known).toContain(permission);
      }
    }
  });
});

describe("consejos de pantalla", () => {
  it("hay consejo para Controles e Indicadores", () => {
    expect(TIPS.controles.title).toBeTruthy();
    expect(TIPS.indicadores.title).toBeTruthy();
  });
});
