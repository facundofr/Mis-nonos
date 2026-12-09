import { describe, expect, it } from "vitest";

import { roundReminderEmail, weekSummaryEmail } from "@/lib/email/templates";

const url = "https://mis-nonos.test/evoluciones";

describe("emails de los recordatorios semanales", () => {
  it("el del jueves dice cuántas faltan, en singular o plural, y lleva el enlace", () => {
    const one = roundReminderEmail({
      to: "kine@ejemplo.com",
      name: "Laura",
      specialtyName: "Kinesiología",
      pending: 1,
      total: 10,
      url,
    });
    expect(one.subject).toBe("Esta semana te falta 1 evolución de Kinesiología");
    expect(one.text).toContain("Llevás 9 de 10 pacientes");
    expect(one.text).toContain(url);

    const many = roundReminderEmail({
      to: "kine@ejemplo.com",
      name: "Laura",
      specialtyName: "Kinesiología",
      pending: 3,
      total: 10,
      url,
    });
    expect(many.subject).toBe("Esta semana te faltan 3 evoluciones de Kinesiología");
    expect(many.html).toContain(url);
  });

  it("el del lunes resume por especialidad, solo con cantidades", () => {
    const message = weekSummaryEmail({
      to: "admin@ejemplo.com",
      name: "Ana",
      siteName: "Sede Centro",
      weekLabel: "semana del 30/11",
      residents: 1,
      rows: [
        { specialtyName: "Kinesiología", missing: 0 },
        { specialtyName: "Psicología", missing: 1 },
        { specialtyName: "Nutrición", missing: 4 },
      ],
      url,
    });
    expect(message.subject).toBe("Evoluciones de la semana del 30/11 · Sede Centro");
    expect(message.text).toContain("de 1 paciente en la residencia");
    expect(message.text).toContain("- Kinesiología: todos con evolución");
    expect(message.text).toContain("- Psicología: 1 paciente sin evolución");
    expect(message.text).toContain("- Nutrición: 4 pacientes sin evolución");
    expect(message.html).toContain("<li>Nutrición: 4 pacientes sin evolución</li>");
  });

  it("escapan el HTML de nombres y especialidades", () => {
    const reminder = roundReminderEmail({
      to: "a@ejemplo.com",
      name: "<b>Laura</b>",
      specialtyName: "Kine & <i>Fisio</i>",
      pending: 2,
      total: 5,
      url,
    });
    expect(reminder.html).not.toContain("<b>Laura</b>");
    expect(reminder.html).toContain("&lt;b&gt;Laura&lt;/b&gt;");
    expect(reminder.html).toContain("Kine &amp; &lt;i&gt;Fisio&lt;/i&gt;");

    const summary = weekSummaryEmail({
      to: "a@ejemplo.com",
      name: "Ana",
      siteName: "Sede",
      weekLabel: "semana",
      residents: 2,
      rows: [{ specialtyName: "<script>x</script>", missing: 2 }],
      url,
    });
    expect(summary.html).not.toContain("<script>");
    expect(summary.text).toContain("de 2 pacientes en la residencia");
  });
});
