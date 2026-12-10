import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  effectivePermissions,
  PERMISSION_KEYS,
  PERMISSIONS,
  rolePermissionPairs,
} from "@/lib/auth/permissions";

// El catálogo está en la migración original y en las que suman permisos. Desde
// los roles nuevos (docs/decisions/0021), la matriz entera se carga en 0040;
// los permisos que llegan después suman sus pares en su propia migración.
const read = (file: string) =>
  readFileSync(path.resolve(__dirname, "../../db/migrations", file), "utf8");
const addedAfterRoles = [
  "0048_permiso_exportar_evoluciones.sql",
  "0053_permiso_indicadores.sql",
  "0055_signos_vitales_permisos.sql",
  "0061_tareas_permisos.sql",
];
const catalogMigrations = [
  "0005_permissions_matrix.sql",
  "0035_care_grants.sql",
  "0037_attendance_grants.sql",
  "0040_roles_master_admin_profesional_asistente.sql",
  ...addedAfterRoles,
]
  .map(read)
  .join("\n");
const matrixMigration = ["0040_roles_master_admin_profesional_asistente.sql", ...addedAfterRoles]
  .map(read)
  .join("\n");
// El abono y las novedades se quitaron después (docs/decisions/0024).
const removalMigration = read("0042_remove_fees_notes_nursing.sql");
const removed = new Set(
  [
    ...(
      removalMigration.match(/DELETE FROM permissions\s+WHERE key IN \(([^)]*)\)/)?.[1] ?? ""
    ).matchAll(/'([a-z_.]+)'/g),
  ].map(([, key]) => key),
);

function permissionsOfRole(role: string) {
  return rolePermissionPairs()
    .filter((pair) => pair.role === role)
    .map((pair) => pair.permission)
    .sort();
}

describe("matriz de permisos (docs/decisions/0021)", () => {
  it("la migración tiene el mismo catálogo que el código", () => {
    const catalog = [...catalogMigrations.matchAll(/\('([a-z_.]+)', '([a-z_]+)', '[^']+'\)/g)]
      .filter(([, key]) => !removed.has(key!))
      .map(([, key, module]) => `${key}:${module}`);
    const expected = PERMISSION_KEYS.map((key) => `${key}:${PERMISSIONS[key].module}`);
    expect(catalog.sort()).toEqual(expected.sort());
  });

  it("la migración tiene los mismos pares (permiso, rol) que el código", () => {
    const pairs = [
      ...matrixMigration.matchAll(/\('([a-z_.]+)', '(master|admin|profesional|asistente)'\)/g),
    ]
      .filter(([, permission]) => !removed.has(permission!))
      .map(([, permission, role]) => `${permission}:${role}`);
    const expected = rolePermissionPairs().map((pair) => `${pair.permission}:${pair.role}`);
    expect(pairs.sort()).toEqual(expected.sort());
    expect(expected).toHaveLength(82);
  });

  it("Master tiene todo, incluido el registro completo de cambios", () => {
    expect(permissionsOfRole("master")).toEqual([...PERMISSION_KEYS].sort());
  });

  it("Administración tiene todo menos el registro completo", () => {
    const admin = permissionsOfRole("admin");
    expect(admin).not.toContain("audit.master");
    expect(admin).toContain("users.manage");
    expect(admin).toContain("residents.update");
    expect(admin).toContain("handover.deliver");
    expect(admin).toHaveLength(PERMISSION_KEYS.length - 1);
  });

  it("Profesional escribe sobre los pacientes, pero no edita datos ni gestiona", () => {
    const profesional = permissionsOfRole("profesional");
    expect(profesional).toContain("care.record");
    expect(profesional).toContain("handover.deliver");
    expect(profesional).toContain("emergencies.manage");
    expect(profesional).not.toContain("residents.update");
    expect(profesional).not.toContain("contacts.manage");
    expect(profesional).not.toContain("users.manage");
    expect(profesional).not.toContain("attendance.read");
    expect(profesional).toHaveLength(15);
  });

  it("evoluciones: Profesional lee y escribe; anula todo solo quien gestiona (0026)", () => {
    const profesional = permissionsOfRole("profesional");
    expect(profesional).toEqual(expect.arrayContaining(["care.read", "care.record"]));
    // Sin care.manage: solo anula las suyas (lo verifica el servicio).
    expect(profesional).not.toContain("care.manage");
    expect(permissionsOfRole("admin")).toContain("care.manage");
    // Asistente no lee evoluciones.
    expect(permissionsOfRole("asistente")).not.toContain("care.read");
  });

  it("el PDF mensual de evoluciones es solo de Master y Administración (D12)", () => {
    expect(PERMISSIONS["care.export"].module).toBe("care");
    expect(permissionsOfRole("master")).toContain("care.export");
    expect(permissionsOfRole("admin")).toContain("care.export");
    expect(permissionsOfRole("profesional")).not.toContain("care.export");
    expect(permissionsOfRole("asistente")).not.toContain("care.export");
  });

  it("los indicadores del mes son solo de Master y Administración (B5)", () => {
    expect(PERMISSIONS["reports.read"].module).toBe("core");
    expect(permissionsOfRole("master")).toContain("reports.read");
    expect(permissionsOfRole("admin")).toContain("reports.read");
    expect(permissionsOfRole("profesional")).not.toContain("reports.read");
    expect(permissionsOfRole("asistente")).not.toContain("reports.read");
  });

  it("los controles van con care.read y care.record: sin Asistente (B2, 0033)", () => {
    for (const key of ["vitals.read", "vitals.record"] as const) {
      expect(PERMISSIONS[key].module).toBe("care");
      expect([...PERMISSIONS[key].roles].sort()).toEqual(
        [...PERMISSIONS["care.record"].roles].sort(),
      );
    }
    expect(permissionsOfRole("asistente")).not.toContain("vitals.read");
    expect(permissionsOfRole("profesional")).toEqual(
      expect.arrayContaining(["vitals.read", "vitals.record"]),
    );
  });

  it("las tareas: crean y cancelan los que cargan el cuidado; las marcan todos (B4, 0036)", () => {
    expect(PERMISSIONS["tasks.manage"].module).toBe("care");
    expect(PERMISSIONS["tasks.complete"].module).toBe("care");
    expect([...PERMISSIONS["tasks.manage"].roles].sort()).toEqual(
      [...PERMISSIONS["care.record"].roles].sort(),
    );
    expect([...PERMISSIONS["tasks.complete"].roles].sort()).toEqual([
      "admin",
      "asistente",
      "master",
      "profesional",
    ]);
    expect(permissionsOfRole("asistente")).not.toContain("tasks.manage");
  });

  it("Asistente ve a los pacientes, ficha y marca sus tareas", () => {
    expect(permissionsOfRole("asistente")).toEqual(
      [
        "attendance.record",
        "emergency.pdf",
        "emergency.view",
        "residents.read",
        "staff.read",
        "tasks.complete",
      ].sort(),
    );
  });
});

describe("effectivePermissions (módulos activables, E3)", () => {
  it("descarta los permisos de módulos apagados y las claves desconocidas", () => {
    const granted = ["residents.read", "care.read", "permiso.inventado"];
    expect([...effectivePermissions(granted, ["core"])]).toEqual(["residents.read"]);
    expect([...effectivePermissions(granted, ["core", "care"])].sort()).toEqual([
      "care.read",
      "residents.read",
    ]);
    expect(effectivePermissions(granted, []).size).toBe(0);
  });
});
