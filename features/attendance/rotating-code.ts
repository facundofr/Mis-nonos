import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

import { sameToken, TOKEN_PATTERN } from "./rules";

/*
 * QR de fichaje que cambia (docs/decisions/0030), sin base de datos. La
 * pantalla de la entrada muestra un código firmado con la hora en que se
 * armó; cambia cada 30 s y el servidor lo acepta solo si tiene menos de
 * 60 s. Una foto del QR deja de servir enseguida.
 *
 * La firma es un HMAC con una clave propia, derivada de BETTER_AUTH_SECRET
 * (HKDF con su propio contexto, como los enlaces a archivos): no hace falta
 * otro secreto. Cubre la residencia, la sede y el código fijo de la sede,
 * así que un código de otra residencia, o de antes de cambiar el código,
 * no vale.
 */

export type AttendanceQrMode = "printed" | "rotating";

export const ATTENDANCE_QR_MODES: readonly AttendanceQrMode[] = ["printed", "rotating"];

/** Cada cuánto cambia el QR de la pantalla. */
export const ROTATING_CODE_REFRESH_MS = 30_000;

/** Hasta cuándo se acepta un código desde que se armó. */
export const ROTATING_CODE_MAX_AGE_MS = 60_000;

/** Margen por si el reloj de dos instancias de la app no coincide justo. */
const CLOCK_SKEW_MS = 5_000;

/** `<segundos desde 1970>.<firma>`: lo que va en /fichar/<código>. */
export const ROTATING_CODE_PATTERN = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;

/** ¿Tiene forma de código del QR, fijo o que cambia? (Sin verificarlo.) */
export function isAttendanceCodeFormat(code: string): boolean {
  return TOKEN_PATTERN.test(code) || ROTATING_CODE_PATTERN.test(code);
}

/** Clave propia de estos códigos, derivada del secreto de la app (HKDF). */
export function deriveAttendanceQrKey(appSecret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", appSecret, "residencia360", "attendance-qr-v1", 32));
}

interface SiteIdentity {
  organizationId: string;
  siteId: string;
  /** El código fijo de la sede (sites.attendance_token). */
  token: string;
}

function signature(key: Buffer, site: SiteIdentity, issuedAt: number): string {
  return createHmac("sha256", key)
    .update(`attendance-qr:${site.organizationId}:${site.siteId}:${site.token}:${issuedAt}`)
    .digest("base64url");
}

/** El código que muestra la pantalla en este momento. */
export function signRotatingCode(input: SiteIdentity & { key: Buffer; now: Date }): string {
  const issuedAt = Math.floor(input.now.getTime() / 1000);
  return `${issuedAt}.${signature(input.key, input, issuedAt)}`;
}

export type CodeStatus = "valid" | "expired" | "invalid";

/**
 * ¿El código lo armó la pantalla de esta sede y tiene menos de 60 s? Uno
 * bien firmado pero viejo es "expired" (para pedir que se vuelva a
 * escanear); cualquier otra cosa, "invalid".
 */
export function checkRotatingCode(
  input: SiteIdentity & { key: Buffer; code: string; now: Date },
): CodeStatus {
  const match = ROTATING_CODE_PATTERN.exec(input.code);
  if (!match) return "invalid";
  const issuedAt = Number(match[1]);
  const expected = Buffer.from(signature(input.key, input, issuedAt));
  const received = Buffer.from(match[2]!);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return "invalid";
  }
  // Los segundos van redondeados para abajo: la edad calculada nunca es
  // menor que la real.
  const age = input.now.getTime() - issuedAt * 1000;
  if (age < -CLOCK_SKEW_MS) return "invalid";
  return age < ROTATING_CODE_MAX_AGE_MS ? "valid" : "expired";
}

/*
 * Comprobante de escaneo: /fichar lo firma cuando abre con un código de la
 * pantalla vigente, atado a la persona, al código y al momento en que abrió.
 * Con él, el botón juzga el código en ese momento y no al tocar: quien
 * escaneó un código de 25 s y tarda en tocar no recibe "venció". Para
 * tenerlo hay que abrir /fichar con el código vigente, así que una foto de
 * más de 60 s sigue sin servir. El botón vale 5 minutos (isFreshScan).
 */
function scanTicketSignature(
  key: Buffer,
  input: { userId: string; code: string; openedAt: number },
): string {
  return createHmac("sha256", key)
    .update(`attendance-scan:${input.userId}:${input.code}:${input.openedAt}`)
    .digest("base64url");
}

export function signScanTicket(
  key: Buffer,
  input: { userId: string; code: string; openedAt: number },
): string {
  return scanTicketSignature(key, input);
}

export function verifyScanTicket(
  key: Buffer,
  input: { userId: string; code: string; openedAt: number; ticket: string },
): boolean {
  if (!Number.isSafeInteger(input.openedAt)) return false;
  const expected = Buffer.from(scanTicketSignature(key, input));
  const received = Buffer.from(input.ticket);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export interface AttendanceSiteCodes {
  id: string;
  organizationId: string;
  attendanceToken: string;
  attendanceQrMode: string;
}

/**
 * ¿Con este código se puede fichar en la sede? Con el QR impreso vale solo
 * el código fijo; con el QR que cambia, solo un código de la pantalla de
 * menos de 60 s (el impreso deja de servir). Sin la clave, ningún código
 * que cambia vale.
 */
export function attendanceCodeStatus(
  site: AttendanceSiteCodes,
  code: string,
  options: { key: Buffer | null; now: Date },
): CodeStatus {
  if (site.attendanceQrMode !== "rotating") {
    return TOKEN_PATTERN.test(code) && sameToken(site.attendanceToken, code) ? "valid" : "invalid";
  }
  if (!options.key) return "invalid";
  return checkRotatingCode({
    key: options.key,
    code,
    now: options.now,
    organizationId: site.organizationId,
    siteId: site.id,
    token: site.attendanceToken,
  });
}
