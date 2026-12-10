import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import { birthdayMonthDays, upcomingBirthdays } from "@/features/residents/birthdays";
import { listBirthdayCandidates } from "@/features/residents/queries";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant } from "@/lib/db/tenant";

import { resident, setupOrg, type TestOrg } from "./support/fixtures";

// Cumpleaños en Inicio (D15): la base filtra por día de nacimiento, solo los
// pacientes activos o internados fuera, y solo de la propia residencia.
// Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-cumple-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-cumple-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

let orgA: TestOrg;
let orgB: TestOrg;

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg(owner, "Residencia A (cumpleaños)"),
    setupOrg(owner, "Residencia B (cumpleaños)"),
  ]);
  await resident(owner, orgA, { firstName: "Hoy", birthDate: "1941-12-09" });
  await resident(owner, orgA, {
    firstName: "Internada",
    status: "hospitalized",
    birthDate: "1938-12-12",
  });
  await resident(owner, orgA, { firstName: "Lejos", birthDate: "1941-12-20" });
  await resident(owner, orgA, {
    firstName: "Egresada",
    status: "discharged",
    birthDate: "1941-12-10",
  });
  await resident(owner, orgA, {
    firstName: "Borrador",
    status: "admission_draft",
    birthDate: "1941-12-10",
  });
  await resident(owner, orgA, { firstName: "Sin fecha" });
  await resident(owner, orgB, { firstName: "De otra residencia", birthDate: "1941-12-09" });
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Cumpleaños de la semana", () => {
  it("trae solo los que cumplen en el rango, activos o internados, de la propia residencia", async () => {
    const today = "2026-12-09";
    const candidates = await withTenant(app, orgA.carer, (tx) =>
      listBirthdayCandidates(tx, { siteId: orgA.siteId, monthDays: birthdayMonthDays(today) }),
    );
    expect(candidates.map((row) => row.firstName).sort()).toEqual(["Hoy", "Internada"]);
    expect(upcomingBirthdays(candidates, today)).toEqual([
      expect.objectContaining({ firstName: "Hoy", daysUntil: 0, turning: 85 }),
      expect.objectContaining({ firstName: "Internada", daysUntil: 3, turning: 88 }),
    ]);
  });

  it("con la sede de otra residencia no ve nada", async () => {
    const candidates = await withTenant(app, orgA.admin, (tx) =>
      listBirthdayCandidates(tx, {
        siteId: orgB.siteId,
        monthDays: birthdayMonthDays("2026-12-09"),
      }),
    );
    expect(candidates).toEqual([]);
    expect(
      await withTenant(app, orgA.admin, (tx) =>
        listBirthdayCandidates(tx, { siteId: orgA.siteId, monthDays: [] }),
      ),
    ).toEqual([]);
  });
});
