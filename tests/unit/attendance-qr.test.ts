import { describe, expect, it } from "vitest";

import {
  attendanceCodeStatus,
  checkRotatingCode,
  deriveAttendanceQrKey,
  isAttendanceCodeFormat,
  ROTATING_CODE_MAX_AGE_MS,
  signRotatingCode,
} from "@/features/attendance/rotating-code";

// QR de fichaje que cambia (docs/decisions/0030). Datos ficticios.

const key = deriveAttendanceQrKey("s".repeat(32));
const site = {
  organizationId: "0193a3c4-0000-7000-8000-000000000001",
  siteId: "0193a3c4-0000-7000-8000-000000000002",
  token: "a".repeat(64),
};
const at = (iso: string) => new Date(iso);
const issued = at("2026-12-09T10:00:00Z");
const code = signRotatingCode({ ...site, key, now: issued });
const after = (ms: number) => new Date(issued.getTime() + ms);

describe("QR que cambia: el código", () => {
  it("lleva la hora y una firma, y se reconoce como código del QR", () => {
    expect(code).toMatch(/^\d{10}\.[A-Za-z0-9_-]{43}$/);
    expect(isAttendanceCodeFormat(code)).toBe(true);
    expect(isAttendanceCodeFormat(site.token)).toBe(true);
    expect(isAttendanceCodeFormat("nada")).toBe(false);
  });

  it("vale menos de 60 s desde que se armó", () => {
    expect(checkRotatingCode({ ...site, key, code, now: issued })).toBe("valid");
    expect(checkRotatingCode({ ...site, key, code, now: after(30_000) })).toBe("valid");
    expect(checkRotatingCode({ ...site, key, code, now: after(59_999) })).toBe("valid");
    expect(checkRotatingCode({ ...site, key, code, now: after(ROTATING_CODE_MAX_AGE_MS) })).toBe(
      "expired",
    );
    expect(checkRotatingCode({ ...site, key, code, now: after(10 * 60_000) })).toBe("expired");
  });

  it("los segundos se redondean para abajo: nunca vale más de 60 s reales", () => {
    const late = signRotatingCode({ ...site, key, now: at("2026-12-09T10:00:00.900Z") });
    expect(
      checkRotatingCode({ ...site, key, code: late, now: at("2026-12-09T10:00:59.950Z") }),
    ).toBe("valid");
    expect(
      checkRotatingCode({ ...site, key, code: late, now: at("2026-12-09T10:01:00.000Z") }),
    ).toBe("expired");
  });

  it("no vale para otra residencia, otra sede, otro código fijo ni con otra clave", () => {
    const now = after(5_000);
    expect(
      checkRotatingCode({ ...site, organizationId: crypto.randomUUID(), key, code, now }),
    ).toBe("invalid");
    expect(checkRotatingCode({ ...site, siteId: crypto.randomUUID(), key, code, now })).toBe(
      "invalid",
    );
    expect(checkRotatingCode({ ...site, token: "b".repeat(64), key, code, now })).toBe("invalid");
    expect(
      checkRotatingCode({ ...site, key: deriveAttendanceQrKey("t".repeat(32)), code, now }),
    ).toBe("invalid");
  });

  it("una firma tocada o una hora cambiada no valen", () => {
    const [time, signature] = code.split(".") as [string, string];
    const tampered = `${time}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
    expect(checkRotatingCode({ ...site, key, code: tampered, now: issued })).toBe("invalid");
    const otherTime = `${Number(time) + 30}.${signature}`;
    expect(checkRotatingCode({ ...site, key, code: otherTime, now: after(40_000) })).toBe(
      "invalid",
    );
  });

  it("un código del futuro no vale (más allá de unos segundos de margen)", () => {
    const future = signRotatingCode({ ...site, key, now: after(60_000) });
    expect(checkRotatingCode({ ...site, key, code: future, now: issued })).toBe("invalid");
  });
});

describe("QR que cambia: qué código vale en cada modo", () => {
  const printed = {
    id: site.siteId,
    organizationId: site.organizationId,
    attendanceToken: site.token,
    attendanceQrMode: "printed",
  };
  const rotating = { ...printed, attendanceQrMode: "rotating" };

  it("con el QR impreso vale solo el código fijo", () => {
    expect(attendanceCodeStatus(printed, site.token, { key, now: issued })).toBe("valid");
    expect(attendanceCodeStatus(printed, "b".repeat(64), { key, now: issued })).toBe("invalid");
    expect(attendanceCodeStatus(printed, code, { key, now: issued })).toBe("invalid");
  });

  it("con el QR que cambia, el impreso deja de valer y vale el de la pantalla", () => {
    expect(attendanceCodeStatus(rotating, site.token, { key, now: issued })).toBe("invalid");
    expect(attendanceCodeStatus(rotating, code, { key, now: after(20_000) })).toBe("valid");
    expect(attendanceCodeStatus(rotating, code, { key, now: after(61_000) })).toBe("expired");
    // Sin la clave, ningún código que cambia vale.
    expect(attendanceCodeStatus(rotating, code, { key: null, now: issued })).toBe("invalid");
  });
});
