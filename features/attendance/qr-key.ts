import "server-only";

import { env } from "@/lib/env";

import { deriveAttendanceQrKey } from "./rotating-code";

const globalForQr = globalThis as unknown as { residencia360AttendanceQrKey?: Buffer };

/**
 * Clave del QR que cambia (docs/decisions/0030), derivada de
 * BETTER_AUTH_SECRET con su propio contexto. Nunca va a los logs.
 */
export function getAttendanceQrKey(): Buffer {
  if (!globalForQr.residencia360AttendanceQrKey) {
    if (!env.BETTER_AUTH_SECRET) throw new Error("Falta la variable BETTER_AUTH_SECRET.");
    globalForQr.residencia360AttendanceQrKey = deriveAttendanceQrKey(env.BETTER_AUTH_SECRET);
  }
  return globalForQr.residencia360AttendanceQrKey;
}
