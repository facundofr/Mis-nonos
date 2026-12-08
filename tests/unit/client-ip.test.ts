import { describe, expect, it } from "vitest";

import { clientIp } from "@/lib/auth/client-ip";

// B1 de la auditoría: detrás de nginx, el cliente puede mandar su propio
// X-Forwarded-For; nginx agrega al final la dirección real ($remote_addr).
describe("clientIp", () => {
  it("toma el último valor de X-Forwarded-For, el que agrega el proxy", () => {
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" });
    expect(clientIp(headers)).toBe("203.0.113.7");
  });

  it("un X-Forwarded-For inventado no cambia la IP que cuenta", () => {
    const real = new Headers({ "x-forwarded-for": "203.0.113.7" });
    const falsa = new Headers({ "x-forwarded-for": "10.9.8.7, 203.0.113.7" });
    expect(clientIp(falsa)).toBe(clientIp(real));
  });

  it("sin X-Forwarded-For usa X-Real-IP", () => {
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
  });

  it("sin encabezados devuelve 'local'", () => {
    expect(clientIp(new Headers())).toBe("local");
  });
});
