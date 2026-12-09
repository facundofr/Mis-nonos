import { describe, expect, it } from "vitest";

import { actionLabel, fieldLabel, formatValue } from "@/features/activity/labels";

describe("etiquetas de la actividad", () => {
  it("nombra las acciones nuevas del fichaje y de las frases", () => {
    expect(actionLabel("attendance.hours_exported")).toBe("Descargó las horas del mes (CSV)");
    expect(actionLabel("attendance.qr_mode_changed")).toMatch(/Cambió cómo se ficha/);
    expect(actionLabel("care.snippet_created")).toBe("Agregó una frase frecuente");
    expect(actionLabel("accion.desconocida")).toBe("accion.desconocida");
  });

  it("traduce campos y valores, y deja vacío como raya", () => {
    expect(fieldLabel("attendanceQrMode")).toBe("QR de fichaje");
    expect(fieldLabel("campoDesconocido")).toBe("campoDesconocido");
    expect(formatValue("attendanceQrMode", "rotating")).toBe("QR en pantalla que cambia");
    expect(formatValue("attendanceQrMode", "printed")).toBe("QR impreso");
    expect(formatValue("active", true)).toBe("Sí");
    expect(formatValue("active", false)).toBe("No");
    expect(formatValue("notes", "")).toBe("—");
    expect(formatValue("notes", null)).toBe("—");
    expect(formatValue("notes", "texto libre")).toBe("texto libre");
  });
});
