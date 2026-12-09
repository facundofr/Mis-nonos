import { and, eq, isNull, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { Transaction } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";

/*
 * Equipo tratante (B1 del roadmap, docs/decisions/0035): lo arman Master y
 * Administración desde la ficha (care.manage, también en la base). Quitar a
 * alguien es darle de baja: el historial queda.
 */

export async function assignToCareTeam(
  tx: Transaction,
  actor: TenantContext,
  input: { residentId: string; userId: string },
): Promise<string> {
  const [resident] = await tx
    .select({ status: schema.residents.status, siteId: schema.residents.siteId })
    .from(schema.residents)
    .where(eq(schema.residents.id, input.residentId));
  if (!resident || !["active", "hospitalized"].includes(resident.status)) {
    throw new DomainError("Ese paciente no está activo: no se le puede armar el equipo.");
  }
  const [member] = await tx
    .select({ specialtyId: schema.organizationMemberships.specialtyId })
    .from(schema.organizationMemberships)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.organizationMemberships.roleId))
    .innerJoin(
      schema.specialties,
      eq(schema.specialties.id, schema.organizationMemberships.specialtyId),
    )
    .where(
      and(
        eq(schema.organizationMemberships.organizationId, actor.organizationId),
        eq(schema.organizationMemberships.userId, input.userId),
        eq(schema.organizationMemberships.status, "active"),
        eq(schema.roles.key, "profesional"),
        eq(schema.specialties.active, true),
      ),
    );
  if (!member?.specialtyId) {
    throw new DomainError("Elegí un Profesional de la residencia con especialidad.", "userId");
  }

  const [row] = await tx
    .insert(schema.careTeam)
    .values({
      organizationId: actor.organizationId,
      siteId: resident.siteId,
      residentId: input.residentId,
      userId: input.userId,
      specialtyId: member.specialtyId,
      createdBy: actor.userId,
    })
    .onConflictDoNothing({
      target: [schema.careTeam.residentId, schema.careTeam.userId],
      where: sql`${schema.careTeam.endedAt} is null`,
    })
    .returning({ id: schema.careTeam.id });
  if (!row) {
    // Ya estaba (o el mismo formulario dos veces): no se duplica ni se audita.
    const [existing] = await tx
      .select({ id: schema.careTeam.id })
      .from(schema.careTeam)
      .where(
        and(
          eq(schema.careTeam.residentId, input.residentId),
          eq(schema.careTeam.userId, input.userId),
          isNull(schema.careTeam.endedAt),
        ),
      );
    if (!existing) throw new DomainError("No se pudo sumar al equipo. Probá de nuevo.");
    return existing.id;
  }
  await recordAudit(tx, actor, {
    action: "care_team.assigned",
    entityType: "care_team",
    entityId: row.id,
    siteId: resident.siteId,
    metadata: {
      residentId: input.residentId,
      userId: input.userId,
      specialtyId: member.specialtyId,
    },
  });
  return row.id;
}

export async function removeFromCareTeam(
  tx: Transaction,
  actor: TenantContext,
  assignmentId: string,
): Promise<{ residentId: string }> {
  const [row] = await tx
    .update(schema.careTeam)
    .set({ endedAt: new Date(), endedBy: actor.userId })
    .where(and(eq(schema.careTeam.id, assignmentId), isNull(schema.careTeam.endedAt)))
    .returning({
      residentId: schema.careTeam.residentId,
      siteId: schema.careTeam.siteId,
      userId: schema.careTeam.userId,
    });
  if (!row) throw new DomainError("Esa persona ya no está en el equipo.");
  await recordAudit(tx, actor, {
    action: "care_team.removed",
    entityType: "care_team",
    entityId: assignmentId,
    siteId: row.siteId,
    metadata: { residentId: row.residentId, userId: row.userId },
  });
  return { residentId: row.residentId };
}
