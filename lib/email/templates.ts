import { BRAND } from "@/lib/brand";

import type { EmailMessage } from "./types";

/*
 * Textos de los emails. Llevan solo lo necesario: nunca datos de residentes
 * (sección 12.10).
 */

export function passwordResetEmail(input: { to: string; name: string; url: string }): EmailMessage {
  const subject = `Crear una nueva contraseña en ${BRAND.appName}`;
  const text = [
    `Hola, ${input.name}:`,
    "",
    "Pediste crear una nueva contraseña. Abrí este enlace (vence en 30 minutos):",
    input.url,
    "",
    "Si no lo pediste, ignorá este email: tu contraseña sigue igual.",
  ].join("\n");
  const html = layout(
    `<p>Hola, ${escapeHtml(input.name)}:</p>
     <p>Pediste crear una nueva contraseña. El enlace vence en 30 minutos.</p>
     ${button(input.url, "Crear contraseña")}
     <p>Si no lo pediste, ignorá este email: tu contraseña sigue igual.</p>`,
    input.url,
  );
  return { to: input.to, subject, text, html };
}

export function invitationEmail(input: {
  to: string;
  name: string;
  organizationName: string;
  roleName: string;
  url: string;
}): EmailMessage {
  const subject = `Te invitaron a ${BRAND.appName}`;
  const text = [
    `Hola, ${input.name}:`,
    "",
    `Te invitaron a usar ${BRAND.appName} en ${input.organizationName}, con el rol ${input.roleName}.`,
    "Para crear tu contraseña, abrí este enlace (vence en 72 horas):",
    input.url,
    "",
    "Si no esperabas esta invitación, ignorá este email.",
  ].join("\n");
  const html = layout(
    `<p>Hola, ${escapeHtml(input.name)}:</p>
     <p>Te invitaron a usar ${escapeHtml(BRAND.appName)} en
        <strong>${escapeHtml(input.organizationName)}</strong>, con el rol
        ${escapeHtml(input.roleName)}. El enlace vence en 72 horas.</p>
     ${button(input.url, "Crear mi contraseña")}
     <p>Si no esperabas esta invitación, ignorá este email.</p>`,
    input.url,
  );
  return { to: input.to, subject, text, html };
}

/**
 * Alta con contraseña provisoria (docs/decisions/0018). La contraseña sirve
 * para entrar una vez: al ingresar, la app pide elegir una propia.
 */
export function temporaryPasswordEmail(input: {
  to: string;
  name: string;
  organizationName: string;
  roleName: string | null;
  password: string;
  loginUrl: string;
}): EmailMessage {
  const subject = input.roleName
    ? `Tu usuario de ${BRAND.appName}`
    : `Tu contraseña provisoria de ${BRAND.appName}`;
  const intro = input.roleName
    ? `Te dieron acceso a ${BRAND.appName} en ${input.organizationName}, con el rol ${input.roleName}.`
    : `Administración de ${input.organizationName} te dio una contraseña provisoria nueva.`;
  const text = [
    `Hola, ${input.name}:`,
    "",
    intro,
    "",
    `Entrá en ${input.loginUrl}`,
    `Email: ${input.to}`,
    `Contraseña provisoria: ${input.password}`,
    "",
    "Al entrar, la app te pide elegir una contraseña propia.",
    "Si no esperabas este email, avisale a la residencia.",
  ].join("\n");
  const html = layout(
    `<p>Hola, ${escapeHtml(input.name)}:</p>
     <p>${escapeHtml(intro)}</p>
     <p>Email: <strong>${escapeHtml(input.to)}</strong><br>
        Contraseña provisoria: <strong style="font-family:ui-monospace,monospace;font-size:16px">${escapeHtml(input.password)}</strong></p>
     ${button(input.loginUrl, "Entrar")}
     <p>Al entrar, la app te pide elegir una contraseña propia.</p>
     <p>Si no esperabas este email, avisale a la residencia.</p>`,
    input.loginUrl,
  );
  return { to: input.to, subject, text, html };
}

/**
 * Marco común de los emails. Con el enlace a la app, el encabezado lleva el
 * logo (el ícono público de la app, en el mismo dominio que el enlace).
 */
function layout(body: string, appLink?: string): string {
  const logo = appLink
    ? `<img src="${escapeHtml(new URL("/icon.png", appLink).toString())}" width="36" height="36" alt="" style="vertical-align:middle;border-radius:8px;margin-right:10px">`
    : "";
  return `<!doctype html><html lang="es"><body style="margin:0;padding:24px;background:#f7faf9;font-family:system-ui,sans-serif;color:#16201e;line-height:1.5">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #dfe6e3;border-radius:12px;padding:24px">
<p style="margin:0 0 16px;font-weight:600;color:#863a2a">${logo}${escapeHtml(BRAND.appName)}</p>
${body}
</div></body></html>`;
}

function button(url: string, label: string): string {
  return `<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#fa8072;color:#1f0f0b;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(label)}</a></p>
<p style="font-size:13px;color:#57625f">Si el botón no funciona, copiá este enlace: ${escapeHtml(url)}</p>`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Acuse a la familia que mandó el formulario público (DC-16, 12.9):
 * genérico, sin datos del futuro residente. Solo se manda si dejó un email.
 */
export function admissionRequestReceivedEmail(input: {
  to: string;
  siteName: string;
}): EmailMessage {
  const subject = `Recibimos tu solicitud · ${input.siteName}`;
  const text = [
    "Hola:",
    "",
    `Recibimos tu solicitud de ingreso en ${input.siteName}. Alguien de la residencia te va a llamar en los próximos días.`,
    "",
    "Si no la mandaste vos, podés ignorar este email.",
  ].join("\n");
  const html = layout(
    `<p>Hola:</p>
     <p>Recibimos tu solicitud de ingreso en ${escapeHtml(input.siteName)}. Alguien de la residencia te va a llamar en los próximos días.</p>
     <p>Si no la mandaste vos, podés ignorar este email.</p>`,
  );
  return { to: input.to, subject, text, html };
}

/**
 * Recordatorio del jueves a un Profesional (D13 del roadmap): cuántas
 * evoluciones le faltan esta semana y el enlace a la ronda. Sin nombres de
 * pacientes ni datos clínicos.
 */
export function roundReminderEmail(input: {
  to: string;
  name: string;
  specialtyName: string;
  pending: number;
  total: number;
  url: string;
}): EmailMessage {
  const missing =
    input.pending === 1 ? "te falta 1 evolución" : `te faltan ${input.pending} evoluciones`;
  const subject = `Esta semana ${missing} de ${input.specialtyName}`;
  const progress = `Llevás ${input.total - input.pending} de ${input.total} pacientes. La semana cierra el domingo.`;
  const text = [
    `Hola, ${input.name}:`,
    "",
    `Esta semana ${missing} de ${input.specialtyName}. ${progress}`,
    "",
    `Abrí la ronda: ${input.url}`,
  ].join("\n");
  const html = layout(
    `<p>Hola, ${escapeHtml(input.name)}:</p>
     <p>Esta semana ${escapeHtml(missing)} de ${escapeHtml(input.specialtyName)}. ${escapeHtml(progress)}</p>
     ${button(input.url, "Abrir la ronda")}`,
    input.url,
  );
  return { to: input.to, subject, text, html };
}

export interface WeekSummaryLine {
  specialtyName: string;
  /** Falta en los resúmenes guardados antes de 0039 y en especialidades sin cuentas. */
  professionalName?: string | null;
  missing: number;
}

/** "Kinesiología (Pablo Díaz)", para el aviso y el email del lunes. */
export const weekSummaryLabel = (row: WeekSummaryLine) =>
  row.professionalName ? `${row.specialtyName} (${row.professionalName})` : row.specialtyName;

/**
 * Resumen del lunes a Master y Administración (D13 del roadmap): cuántos
 * pacientes quedaron sin evolución de cada Profesional la semana anterior.
 * Solo cantidades.
 */
export function weekSummaryEmail(input: {
  to: string;
  name: string;
  siteName: string;
  weekLabel: string;
  residents: number;
  rows: WeekSummaryLine[];
  url: string;
}): EmailMessage {
  const subject = `Evoluciones de la ${input.weekLabel} · ${input.siteName}`;
  const line = (row: WeekSummaryLine) =>
    `${weekSummaryLabel(row)}: ${
      row.missing === 0
        ? "todos con evolución"
        : `${row.missing} ${row.missing === 1 ? "paciente" : "pacientes"} sin evolución`
    }`;
  const intro = `Así quedó la ${input.weekLabel}, de ${input.residents} ${
    input.residents === 1 ? "paciente" : "pacientes"
  } en la residencia:`;
  const text = [
    `Hola, ${input.name}:`,
    "",
    intro,
    ...input.rows.map((row) => `- ${line(row)}`),
    "",
    `Abrí Evoluciones: ${input.url}`,
  ].join("\n");
  const html = layout(
    `<p>Hola, ${escapeHtml(input.name)}:</p>
     <p>${escapeHtml(intro)}</p>
     <ul>${input.rows.map((row) => `<li>${escapeHtml(line(row))}</li>`).join("")}</ul>
     ${button(input.url, "Abrir Evoluciones")}`,
    input.url,
  );
  return { to: input.to, subject, text, html };
}
