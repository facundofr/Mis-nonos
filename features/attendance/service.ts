import { randomBytes } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import * as schema from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { Transaction } from "@/lib/db/client";
import type { TenantContext } from "@/lib/db/tenant";
import { DomainError } from "@/lib/errors";

import { recentRecords } from "./queries";
import {
  attendanceCodeStatus,
  ATTENDANCE_QR_MODES,
  type AttendanceQrMode,
  type CodeStatus,
  verifyScanTicket,
} from "./rotating-code";
import { isDuplicate, isFreshScan, nextKind, type AttendanceKind } from "./rules";

/*
 * Asistencia del personal (docs/decisions/0020). La hora es la del servidor
 * y cada persona registra solo la suya (también lo exige RLS). El código del
 * QR nunca va a los logs ni a la auditoría.
 *
 * El código puede ser el fijo del QR impreso o, si la sede eligió el QR que
 * cambia (0030), el de la pantalla de la entrada, que vale 60 s.
 */

export const INVALID_TOKEN_MESSAGE = "Este código ya no vale: pedí el QR actualizado.";
export const EXPIRED_CODE_MESSAGE =
  "El código del QR venció: volvé a escanear el de la pantalla de la entrada.";

/** Para verificar el código: la clave del QR que cambia y la hora. */
export interface CodeCheckOptions {
  /** Clave del QR que cambia (getAttendanceQrKey). Sin ella, esos códigos no valen. */
  qrKey?: Buffer | null;
  now?: Date;
}

/** La sede y el estado del código: vigente, vencido (QR que cambia) o inválido. */
async function checkSiteCode(
  tx: Transaction,
  siteId: string,
  code: string,
  options: CodeCheckOptions,
): Promise<{ siteId: string; status: CodeStatus }> {
  const [site] = await tx
    .select({
      id: schema.sites.id,
      organizationId: schema.sites.organizationId,
      attendanceToken: schema.sites.attendanceToken,
      attendanceQrMode: schema.sites.attendanceQrMode,
      status: schema.sites.status,
    })
    .from(schema.sites)
    .where(eq(schema.sites.id, siteId));
  if (!site || site.status !== "active") return { siteId, status: "invalid" };
  return {
    siteId: site.id,
    status: attendanceCodeStatus(site, code, {
      key: options.qrKey ?? null,
      now: options.now ?? new Date(),
    }),
  };
}

/** ¿El código del enlace es el vigente para esta sede? */
export async function isValidAttendanceToken(
  tx: Transaction,
  siteId: string,
  token: string,
  options: CodeCheckOptions = {},
): Promise<boolean> {
  return (await checkSiteCode(tx, siteId, token, options)).status === "valid";
}

/**
 * Registra la entrada o la salida, según el último registro. Un doble toque
 * (lo mismo hace menos de 2 minutos) no se repite. Con el QR que cambia, el
 * código tiene que haber estado vigente (menos de 60 s) cuando se abrió
 * /fichar, según el comprobante firmado de la página, o, sin comprobante,
 * en este momento.
 */
export async function recordAttendance(
  tx: Transaction,
  actor: TenantContext,
  input: {
    siteId: string;
    token: string;
    qrKey?: Buffer | null;
    scan?: { openedAt: number; ticket: string } | null;
  },
  now = new Date(),
): Promise<{ kind: AttendanceKind; occurredAt: Date }> {
  const scanned =
    input.qrKey &&
    input.scan &&
    isFreshScan(input.scan.openedAt, now) &&
    input.scan.openedAt <= now.getTime() &&
    verifyScanTicket(input.qrKey, {
      userId: actor.userId,
      code: input.token,
      openedAt: input.scan.openedAt,
      ticket: input.scan.ticket,
    })
      ? new Date(input.scan.openedAt)
      : now;
  const site = await checkSiteCode(tx, input.siteId, input.token, {
    qrKey: input.qrKey,
    now: scanned,
  });
  if (site.status === "expired") throw new DomainError(EXPIRED_CODE_MESSAGE);
  if (site.status !== "valid") throw new DomainError(INVALID_TOKEN_MESSAGE);

  const [last] = await recentRecords(tx, { siteId: site.siteId, userId: actor.userId });
  // Un segundo toque enseguida (o una recarga) no cambia de entrada a salida:
  // devuelve lo que ya quedó registrado.
  if (last && isDuplicate(last, last.kind, now)) {
    return { kind: last.kind, occurredAt: last.occurredAt };
  }
  const kind = nextKind(last ?? null, now);

  const [row] = await tx
    .insert(schema.attendanceRecords)
    .values({
      organizationId: actor.organizationId,
      siteId: site.siteId,
      userId: actor.userId,
      kind,
    })
    .returning({
      id: schema.attendanceRecords.id,
      occurredAt: schema.attendanceRecords.occurredAt,
    });
  await recordAudit(tx, actor, {
    action: kind === "in" ? "attendance.in" : "attendance.out",
    entityType: "attendance_record",
    entityId: row!.id,
    siteId: site.siteId,
  });
  return { kind, occurredAt: row!.occurredAt };
}

const newToken = () => randomBytes(32).toString("hex");

/** Código nuevo para el QR: el impreso deja de funcionar. */
export async function rotateAttendanceToken(
  tx: Transaction,
  actor: TenantContext,
  siteId: string,
): Promise<void> {
  const [site] = await tx
    .update(schema.sites)
    .set({ attendanceToken: newToken(), updatedAt: new Date() })
    .where(eq(schema.sites.id, siteId))
    .returning({ id: schema.sites.id });
  if (!site) throw new DomainError("No encontramos la sede.");
  await recordAudit(tx, actor, {
    action: "attendance.token_rotated",
    entityType: "site",
    entityId: site.id,
    siteId: site.id,
  });
}

/**
 * Cómo se ficha en la sede (0030): QR impreso o QR en una pantalla que
 * cambia. Al pasar al QR que cambia, el código fijo también cambia: así una
 * foto del QR impreso no sirve ni para fichar ni para abrir la pantalla.
 * Devuelve si cambió el código (hay que abrir el enlace nuevo en la pantalla).
 */
export async function setAttendanceQrMode(
  tx: Transaction,
  actor: TenantContext,
  siteId: string,
  mode: AttendanceQrMode,
): Promise<{ changed: boolean; tokenRotated: boolean }> {
  if (!ATTENDANCE_QR_MODES.includes(mode)) throw new DomainError("Elegí cómo se ficha.");
  // La acción ya lo exige con can(); se repite acá con la misma función que
  // usan las políticas, porque la tabla sites no distingue permisos.
  const allowed = await tx.execute<{ allowed: boolean }>(
    sql`select app.current_user_can('settings.manage') as allowed`,
  );
  if (allowed.rows[0]?.allowed !== true) {
    throw new DomainError("No tenés permiso para cambiar cómo se ficha.");
  }
  const [site] = await tx
    .select({ mode: schema.sites.attendanceQrMode })
    .from(schema.sites)
    .where(eq(schema.sites.id, siteId))
    .for("update");
  if (!site) throw new DomainError("No encontramos la sede.");
  if (site.mode === mode) return { changed: false, tokenRotated: false };

  const tokenRotated = mode === "rotating";
  await tx
    .update(schema.sites)
    .set({
      attendanceQrMode: mode,
      ...(tokenRotated ? { attendanceToken: newToken() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.sites.id, siteId));
  await recordAudit(tx, actor, {
    action: "attendance.qr_mode_changed",
    entityType: "site",
    entityId: siteId,
    siteId,
    changes: { attendanceQrMode: { antes: site.mode, despues: mode } },
    metadata: { tokenRotated },
  });
  return { changed: true, tokenRotated };
}
