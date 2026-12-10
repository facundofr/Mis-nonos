import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import * as schema from "@/db/schema";
import type { Database } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";
import { createOrganization } from "@/lib/organizations/create";

/*
 * Datos de prueba compartidos por las pruebas de integración del roadmap R3
 * (controles, alertas, equipo tratante y tareas): residencias, personas y
 * pacientes ficticios, creados con el rol dueño (sin RLS).
 */

export type RoleKey = "master" | "admin" | "profesional" | "asistente";

export interface TestOrg {
  organizationId: string;
  siteId: string;
  master: TenantContext;
  admin: TenantContext;
  kinesiologist: TenantContext;
  psychologist: TenantContext;
  carer: TenantContext;
  specialties: Record<string, string>;
  roles: Record<RoleKey, string>;
}

export async function roleIds(owner: Database): Promise<Record<RoleKey, string>> {
  const rows = await owner
    .select({ id: schema.roles.id, key: schema.roles.key })
    .from(schema.roles)
    .where(isNull(schema.roles.organizationId));
  return Object.fromEntries(rows.map((row) => [row.key, row.id])) as Record<RoleKey, string>;
}

export async function member(
  owner: Database,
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

/** Una residencia con una persona de cada rol (y dos profesionales con especialidad). */
export async function setupOrg(owner: Database, name: string): Promise<TestOrg> {
  const created = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: name,
      siteName: "Sede central",
      adminEmail: `admin-${randomUUID()}@prueba.test`,
      adminName: "Administración",
    }),
  );
  const { organizationId, siteId } = created;
  const rows = await owner
    .select({ id: schema.specialties.id, name: schema.specialties.name })
    .from(schema.specialties)
    .where(eq(schema.specialties.organizationId, organizationId));
  const specialties = Object.fromEntries(rows.map((row) => [row.name, row.id]));
  return {
    organizationId,
    siteId,
    master: await member(owner, organizationId, "Raúl Master", "master"),
    admin: await member(owner, organizationId, "Elena Ruiz", "admin"),
    kinesiologist: await member(
      owner,
      organizationId,
      "Pablo Kine",
      "profesional",
      specialties["Kinesiología"],
    ),
    psychologist: await member(
      owner,
      organizationId,
      "Sofía Psico",
      "profesional",
      specialties["Psicología"],
    ),
    carer: await member(owner, organizationId, "Jorge Suárez", "asistente"),
    specialties,
    roles: await roleIds(owner),
  };
}

/** Un paciente ficticio, directo en la base (sin el ingreso guiado). */
export async function resident(
  owner: Database,
  org: { organizationId: string; siteId: string },
  input: {
    firstName: string;
    lastName?: string;
    status?: "active" | "hospitalized" | "discharged" | "admission_draft";
    birthDate?: string | null;
    roomLabel?: string | null;
  },
): Promise<string> {
  const status = input.status ?? "active";
  const [row] = await owner
    .insert(schema.residents)
    .values({
      organizationId: org.organizationId,
      siteId: org.siteId,
      firstName: input.firstName,
      lastName: input.lastName ?? "Prueba",
      birthDate: input.birthDate ?? null,
      roomLabel: input.roomLabel ?? null,
      status,
      ...(status === "hospitalized"
        ? { hospitalizationPlace: "Hospital de prueba", hospitalizedSince: "2026-12-01" }
        : {}),
      ...(status === "discharged" ? { dischargeDate: "2026-12-01", dischargeReason: "alta" } : {}),
    })
    .returning({ id: schema.residents.id });
  return row!.id;
}

/** El mensaje de un error de negocio (falla si la operación funciona). */
export async function domainError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.message;
    throw error;
  }
  throw new Error("Se esperaba un error de dominio");
}

/** El código de un error de PostgreSQL (Drizzle lo envuelve en `cause`). */
export async function pgErrorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    const cause = ((error as { cause?: unknown }).cause ?? error) as { code?: string };
    return cause.code;
  }
  throw new Error("Se esperaba un error de PostgreSQL");
}
