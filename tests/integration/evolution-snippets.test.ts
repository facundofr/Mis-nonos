import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import { countActiveSnippets, listSnippets } from "@/features/care/queries";
import { snippetSchema } from "@/features/care/schemas";
import { createSnippet, moveSnippet, updateSnippet } from "@/features/care/service";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";
import { createOrganization } from "@/lib/organizations/create";

// Frases frecuentes por especialidad (D14 del roadmap): las arma quien
// gestiona el cuidado y aparecen al evolucionar. Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-frases-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-frases-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

type RoleKey = "master" | "admin" | "profesional" | "asistente";

interface Org {
  organizationId: string;
  admin: TenantContext;
  master: TenantContext;
  kinesiologist: TenantContext;
  carer: TenantContext;
  specialties: Record<string, string>;
}

let orgA: Org;
let orgB: Org;

async function member(
  organizationId: string,
  name: string,
  role: RoleKey,
  specialtyId: string | null = null,
): Promise<TenantContext> {
  const [user] = await owner
    .insert(schema.users)
    .values({ name, email: `${randomUUID()}@prueba.test` })
    .returning({ id: schema.users.id });
  const [roleRow] = await owner
    .select({ id: schema.roles.id })
    .from(schema.roles)
    .where(and(eq(schema.roles.key, role), isNull(schema.roles.organizationId)));
  await owner
    .insert(schema.organizationMemberships)
    .values({ organizationId, userId: user!.id, roleId: roleRow!.id, specialtyId });
  return { organizationId, userId: user!.id };
}

async function setupOrg(name: string): Promise<Org> {
  const created = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: name,
      siteName: "Sede central",
      adminEmail: `admin-${randomUUID()}@prueba.test`,
      adminName: "Administración",
    }),
  );
  const { organizationId } = created;
  const rows = await owner
    .select({ id: schema.specialties.id, name: schema.specialties.name })
    .from(schema.specialties)
    .where(eq(schema.specialties.organizationId, organizationId));
  const specialties = Object.fromEntries(rows.map((row) => [row.name, row.id]));
  return {
    organizationId,
    admin: await member(organizationId, "Elena Ruiz", "admin"),
    master: await member(organizationId, "Raúl Master", "master"),
    kinesiologist: await member(
      organizationId,
      "Pablo Kine",
      "profesional",
      specialties["Kinesiología"],
    ),
    carer: await member(organizationId, "Jorge Suárez", "asistente"),
    specialties,
  };
}

const snippet = (text: string) => snippetSchema.parse({ text, active: "on" });

async function domainError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.message;
    throw error;
  }
  throw new Error("Se esperaba un error de dominio");
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg("Residencia A (frases)"),
    setupOrg("Residencia B (frases)"),
  ]);
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Frases frecuentes", () => {
  it("Administración las agrega; quedan en orden y en la auditoría", async () => {
    const kine = orgA.specialties["Kinesiología"]!;
    const first = await withTenant(app, orgA.admin, (tx) =>
      createSnippet(tx, orgA.admin, kine, snippet("Buena tolerancia al ejercicio.")),
    );
    await withTenant(app, orgA.master, (tx) =>
      createSnippet(tx, orgA.master, kine, snippet("Se trabajó marcha con andador.")),
    );
    const list = await withTenant(app, orgA.admin, (tx) => listSnippets(tx, { specialtyId: kine }));
    expect(list.map((row) => row.text)).toEqual([
      "Buena tolerancia al ejercicio.",
      "Se trabajó marcha con andador.",
    ]);
    const [row] = await owner
      .select()
      .from(schema.evolutionSnippets)
      .where(eq(schema.evolutionSnippets.id, first));
    expect(row).toMatchObject({ createdBy: orgA.admin.userId, active: true });
    const audits = await owner
      .select({ action: schema.auditEvents.action })
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, first));
    expect(audits.map((audit) => audit.action)).toEqual(["care.snippet_created"]);
  });

  it("no repite una frase en la misma especialidad, pero sí en otra", async () => {
    expect(
      await domainError(
        withTenant(app, orgA.admin, (tx) =>
          createSnippet(
            tx,
            orgA.admin,
            orgA.specialties["Kinesiología"]!,
            snippet("Buena tolerancia al ejercicio."),
          ),
        ),
      ),
    ).toBe("Esa frase ya está en la especialidad.");
    await withTenant(app, orgA.admin, (tx) =>
      createSnippet(
        tx,
        orgA.admin,
        orgA.specialties["Psicología"]!,
        snippet("Buena tolerancia al ejercicio."),
      ),
    );
  });

  it("al evolucionar se ofrecen solo las activas de la especialidad", async () => {
    const kine = orgA.specialties["Kinesiología"]!;
    const extra = await withTenant(app, orgA.admin, (tx) =>
      createSnippet(tx, orgA.admin, kine, snippet("Dolor lumbar sin cambios.")),
    );
    await withTenant(app, orgA.admin, (tx) =>
      updateSnippet(tx, orgA.admin, extra, { text: "Dolor lumbar sin cambios.", active: false }),
    );
    const offered = await withTenant(app, orgA.kinesiologist, (tx) =>
      listSnippets(tx, { specialtyId: kine, activeOnly: true }),
    );
    expect(offered.map((row) => row.text)).toEqual([
      "Buena tolerancia al ejercicio.",
      "Se trabajó marcha con andador.",
    ]);
    expect(offered.every((row) => row.specialtyId === kine)).toBe(true);
    // En Configuración se ven también las inactivas.
    const all = await withTenant(app, orgA.admin, (tx) => listSnippets(tx, { specialtyId: kine }));
    expect(all.find((row) => row.id === extra)).toMatchObject({ active: false });
    expect(await withTenant(app, orgA.admin, (tx) => countActiveSnippets(tx))).toEqual({
      snippets: 3,
      specialties: 2,
    });
  });

  it("se pueden reordenar", async () => {
    const kine = orgA.specialties["Kinesiología"]!;
    const [, second] = await withTenant(app, orgA.admin, (tx) =>
      listSnippets(tx, { specialtyId: kine, activeOnly: true }),
    );
    await withTenant(app, orgA.admin, (tx) => moveSnippet(tx, orgA.admin, second!.id, "up"));
    const reordered = await withTenant(app, orgA.admin, (tx) =>
      listSnippets(tx, { specialtyId: kine, activeOnly: true }),
    );
    expect(reordered[0]?.id).toBe(second!.id);
  });
});

describe("Permisos en la base", () => {
  it("un Profesional las lee pero no puede crearlas ni desactivarlas", async () => {
    const kine = orgA.specialties["Kinesiología"]!;
    await expect(
      withTenant(app, orgA.kinesiologist, (tx) =>
        createSnippet(tx, orgA.kinesiologist, kine, snippet("Frase sin permiso.")),
      ),
    ).rejects.toMatchObject({ cause: { code: "42501" } });

    const [target] = await withTenant(app, orgA.kinesiologist, (tx) =>
      listSnippets(tx, { specialtyId: kine, activeOnly: true }),
    );
    expect(
      await domainError(
        withTenant(app, orgA.kinesiologist, (tx) =>
          updateSnippet(tx, orgA.kinesiologist, target!.id, { text: target!.text, active: false }),
        ),
      ),
    ).toBe("Esa frase no existe.");
    const [row] = await owner
      .select({ active: schema.evolutionSnippets.active })
      .from(schema.evolutionSnippets)
      .where(eq(schema.evolutionSnippets.id, target!.id));
    expect(row?.active).toBe(true);
  });

  it("Asistente no las ve", async () => {
    const list = await withTenant(app, orgA.carer, (tx) =>
      listSnippets(tx, { specialtyId: orgA.specialties["Kinesiología"]! }),
    );
    expect(list).toEqual([]);
  });

  it("la app no puede borrarlas", async () => {
    await expect(
      withTenant(app, orgA.admin, (tx) =>
        tx
          .delete(schema.evolutionSnippets)
          .where(eq(schema.evolutionSnippets.organizationId, orgA.organizationId)),
      ),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});

describe("Aislamiento entre residencias", () => {
  it("una residencia no ve las frases de otra", async () => {
    const kineA = orgA.specialties["Kinesiología"]!;
    const fromB = await withTenant(app, orgB.admin, (tx) =>
      listSnippets(tx, { specialtyId: kineA }),
    );
    expect(fromB).toEqual([]);
    const all = await withTenant(app, orgB.admin, (tx) =>
      tx.select({ id: schema.evolutionSnippets.id }).from(schema.evolutionSnippets),
    );
    expect(all).toEqual([]);
    expect(await withTenant(app, orgB.admin, (tx) => countActiveSnippets(tx))).toEqual({
      snippets: 0,
      specialties: 0,
    });
  });

  it("no se puede agregar una frase a la especialidad de otra residencia", async () => {
    const kineA = orgA.specialties["Kinesiología"]!;
    expect(
      await domainError(
        withTenant(app, orgB.admin, (tx) =>
          createSnippet(tx, orgB.admin, kineA, snippet("Frase cruzada.")),
        ),
      ),
    ).toBe("Elegí la especialidad.");
    // Ni salteando el servicio: la clave foránea exige la misma residencia.
    await expect(
      withTenant(app, orgB.admin, (tx) =>
        tx.insert(schema.evolutionSnippets).values({
          organizationId: orgB.organizationId,
          specialtyId: kineA,
          text: "Frase cruzada.",
          createdBy: orgB.admin.userId,
        }),
      ),
    ).rejects.toMatchObject({ cause: { code: "23503" } });
  });

  it("no se pueden cambiar las frases de otra residencia", async () => {
    const [target] = await withTenant(app, orgA.admin, (tx) =>
      listSnippets(tx, { specialtyId: orgA.specialties["Kinesiología"]! }),
    );
    expect(
      await domainError(
        withTenant(app, orgB.admin, (tx) =>
          updateSnippet(tx, orgB.admin, target!.id, { text: "Cambiada", active: false }),
        ),
      ),
    ).toBe("Esa frase no existe.");
  });
});
