import { randomUUID } from "node:crypto";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import { lastWeekSummaries, pendingRoundReminders } from "@/features/care/reminders";
import { evolutionSchema } from "@/features/care/schemas";
import { recordEvolution, voidEncounter } from "@/features/care/service";
import { residentDataSchema } from "@/features/residents/schemas";
import { startAdmission } from "@/features/residents/service";
import { technicalEmailFor } from "@/lib/auth/identifiers";
import { createDb, createPool } from "@/lib/db/client";
import { withSystemTenant, withTenant, type TenantContext } from "@/lib/db/tenant";
import { MemoryEmailSender } from "@/lib/email/senders";
import type { EmailMessage, EmailSender } from "@/lib/email/types";
import { createOrganization } from "@/lib/organizations/create";
import { sendRoundReminders, sendWeekSummaries } from "@/worker/jobs/care-reminders";

// Recordatorios de la ronda de evoluciones (D13 del roadmap): a quién se le
// avisa, que no se repiten si el trabajo corre dos veces, que no cruzan
// residencias y que el resumen cuenta bien. Datos ficticios.

const { ownerUrl, appUrl, workerUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-recordatorios-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-recordatorios-app" });
const workerPool = createPool(workerUrl, { application_name: "pruebas-recordatorios-worker" });
const owner = createDb(ownerPool);
const app = createDb(appPool);
const worker = createDb(workerPool);

const APP_URL = "https://app.prueba.test";
// Jueves 10/12/2026 10:00 en Argentina: la semana empezó el lunes 07/12.
const THURSDAY = new Date("2026-12-10T13:00:00Z");
const FRIDAY = new Date("2026-12-11T20:00:00Z");
// Lunes 14/12/2026 9:00 en Argentina: resume la semana del 07/12 al 13/12.
const MONDAY = new Date("2026-12-14T12:00:00Z");
// Apellido de los pacientes: nunca puede aparecer en un aviso ni en un email.
const PATIENT_LAST_NAME = "Zarategui";

type RoleKey = "master" | "admin" | "profesional" | "asistente";

async function member(
  organizationId: string,
  name: string,
  role: RoleKey,
  options: { specialtyId?: string | null; email?: string; status?: "active" | "disabled" } = {},
): Promise<TenantContext> {
  const [user] = await owner
    .insert(schema.users)
    .values({ name, email: options.email ?? `${randomUUID()}@prueba.test` })
    .returning({ id: schema.users.id });
  const [roleRow] = await owner
    .select({ id: schema.roles.id })
    .from(schema.roles)
    .where(and(eq(schema.roles.key, role), isNull(schema.roles.organizationId)));
  await owner.insert(schema.organizationMemberships).values({
    organizationId,
    userId: user!.id,
    roleId: roleRow!.id,
    specialtyId: options.specialtyId ?? null,
    status: options.status ?? "active",
  });
  return { organizationId, userId: user!.id };
}

async function resident(
  organizationId: string,
  siteId: string,
  actor: TenantContext,
  firstName: string,
  status: "active" | "hospitalized",
  roomLabel: string,
): Promise<string> {
  const { residentId } = await withTenant(app, actor, (tx) =>
    startAdmission(
      tx,
      actor,
      siteId,
      residentDataSchema.parse({
        firstName,
        lastName: PATIENT_LAST_NAME,
        admissionDate: "2026-10-14",
        admissionModality: "private",
        coverageType: "none",
      }),
    ),
  );
  await owner
    .update(schema.residents)
    .set(
      status === "hospitalized"
        ? {
            status,
            roomLabel,
            hospitalizationPlace: "Hospital de prueba",
            hospitalizedSince: "2026-12-01",
          }
        : { status, roomLabel },
    )
    .where(eq(schema.residents.id, residentId));
  return residentId;
}

async function evolve(
  author: TenantContext,
  residentId: string,
  occurredDate: string,
  occurredTime: string,
  now: Date,
): Promise<string> {
  return withTenant(app, author, (tx) =>
    recordEvolution(
      tx,
      author,
      {
        ...evolutionSchema.parse({ notes: "Texto clínico de prueba.", occurredDate, occurredTime }),
        residentId,
      },
      now,
    ),
  );
}

async function setupOrg(name: string) {
  const created = await owner.transaction((tx) =>
    createOrganization(tx, {
      organizationName: name,
      siteName: "Sede central",
      adminEmail: `admin-${randomUUID()}@prueba.test`,
      adminName: "Administración",
    }),
  );
  const rows = await owner
    .select({ id: schema.specialties.id, name: schema.specialties.name })
    .from(schema.specialties)
    .where(eq(schema.specialties.organizationId, created.organizationId));
  const specialties = Object.fromEntries(rows.map((row) => [row.name, row.id])) as Record<
    string,
    string
  >;
  return { ...created, specialties };
}

const ids = {
  orgA: "",
  orgB: "",
  kine: {} as TenantContext,
  kineNoEmail: {} as TenantContext,
  psycho: {} as TenantContext,
  nutrition: {} as TenantContext,
  legacy: {} as TenantContext,
  disabledKine: {} as TenantContext,
  admin: {} as TenantContext,
  master: {} as TenantContext,
  carer: {} as TenantContext,
  kineB: {} as TenantContext,
  adminB: {} as TenantContext,
  bruno: "",
};

const deps = (sender: EmailSender, now: Date) => ({
  workerDb: worker,
  appDb: app,
  sender,
  appUrl: APP_URL,
  now,
});

/** Los avisos de un tipo, de estas personas (la base es compartida con otras pruebas). */
async function noticesOf(type: string, userIds: string[]) {
  return owner
    .select({
      recipientUserId: schema.notifications.recipientUserId,
      organizationId: schema.notifications.organizationId,
      title: schema.notifications.title,
      body: schema.notifications.body,
      link: schema.notifications.link,
    })
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.type, type),
        inArray(schema.notifications.recipientUserId, userIds),
      ),
    );
}

async function emailsOf(userIds: string[]): Promise<string[]> {
  const rows = await owner
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(inArray(schema.users.id, userIds));
  return rows.map((row) => row.email);
}

const sentTo = (sender: MemoryEmailSender, emails: string[]) =>
  sender.sent.filter((message) => emails.includes(message.to));

beforeAll(async () => {
  const a = await setupOrg("Residencia A (recordatorios)");
  const b = await setupOrg("Residencia B (recordatorios)");
  ids.orgA = a.organizationId;
  ids.orgB = b.organizationId;

  ids.admin = await member(a.organizationId, "Elena Ruiz", "admin");
  ids.master = await member(a.organizationId, "Raúl Master", "master");
  ids.carer = await member(a.organizationId, "Jorge Suárez", "asistente");
  ids.kine = await member(a.organizationId, "Pablo Kine", "profesional", {
    specialtyId: a.specialties["Kinesiología"],
  });
  // Cuenta sin email (con usuario, DC-11): aviso en la app, sin email.
  ids.kineNoEmail = await member(a.organizationId, "Lucía Kine", "profesional", {
    specialtyId: a.specialties["Kinesiología"],
    email: technicalEmailFor(`lucia.${randomUUID().slice(0, 8)}`),
  });
  ids.psycho = await member(a.organizationId, "Sofía Psico", "profesional", {
    specialtyId: a.specialties["Psicología"],
  });
  ids.nutrition = await member(a.organizationId, "Nora Nutri", "profesional", {
    specialtyId: a.specialties["Nutrición"],
  });
  ids.legacy = await member(a.organizationId, "Luis Antiguo", "profesional");
  ids.disabledKine = await member(a.organizationId, "Dario Baja", "profesional", {
    specialtyId: a.specialties["Kinesiología"],
    status: "disabled",
  });
  // Nutrición está desactivada: su profesional no puede evolucionar y no recibe nada.
  await owner
    .update(schema.specialties)
    .set({ active: false })
    .where(eq(schema.specialties.id, a.specialties["Nutrición"]!));

  const ana = await resident(a.organizationId, a.siteId, ids.admin, "Ana", "active", "1");
  ids.bruno = await resident(a.organizationId, a.siteId, ids.admin, "Bruno", "active", "2");
  await resident(a.organizationId, a.siteId, ids.admin, "Carmen", "hospitalized", "3");

  // Semana del 07/12. Kinesiología: Ana sí; Bruno, una del domingo anterior y
  // una de esta semana anulada (le falta). Psicología: los dos.
  await evolve(ids.kine, ana, "2026-12-08", "10:00", THURSDAY);
  await evolve(ids.kine, ids.bruno, "2026-12-06", "23:59", THURSDAY);
  const voided = await evolve(ids.kine, ids.bruno, "2026-12-09", "11:00", THURSDAY);
  await withTenant(app, ids.kine, (tx) =>
    voidEncounter(tx, ids.kine, voided, { voidReason: "Era de otro paciente" }),
  );
  await evolve(ids.psycho, ana, "2026-12-07", "09:00", THURSDAY);
  await evolve(ids.psycho, ids.bruno, "2026-12-09", "16:00", THURSDAY);

  // B: un paciente y una kinesióloga sin evoluciones esta semana.
  ids.adminB = await member(b.organizationId, "Adriana Admin", "admin");
  ids.kineB = await member(b.organizationId, "Beatriz Kine", "profesional", {
    specialtyId: b.specialties["Kinesiología"],
  });
  await resident(b.organizationId, b.siteId, ids.adminB, "Dora", "active", "9");
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end(), workerPool.end()]);
});

describe("Jueves: a quién le falta esta semana", () => {
  it("la cuenta es la de la ronda: solo los profesionales con pendientes", async () => {
    const reminders = await withSystemTenant(app, ids.orgA, (tx) =>
      pendingRoundReminders(tx, THURSDAY),
    );
    expect(
      reminders
        .map((row) => ({
          userId: row.userId,
          specialtyName: row.specialtyName,
          pending: row.pending,
          total: row.total,
          weekStart: row.weekStart,
        }))
        .sort((x, y) => x.userId.localeCompare(y.userId)),
    ).toEqual(
      // Lucía no evolucionó a nadie: las de Pablo no cuentan para ella (0039).
      [
        { who: ids.kine, pending: 1 },
        { who: ids.kineNoEmail, pending: 2 },
      ]
        .map(({ who, pending }) => ({
          userId: who.userId,
          specialtyName: "Kinesiología",
          pending,
          total: 2,
          weekStart: "2026-12-07",
        }))
        .sort((x, y) => x.userId.localeCompare(y.userId)),
    );
  });

  it("avisa y manda el email solo a quien le falta, sin datos de pacientes", async () => {
    const sender = new MemoryEmailSender();
    await sendRoundReminders(deps(sender, THURSDAY));

    const everyoneA = [
      ids.kine,
      ids.kineNoEmail,
      ids.psycho,
      ids.nutrition,
      ids.legacy,
      ids.disabledKine,
      ids.admin,
      ids.master,
      ids.carer,
    ].map((who) => who.userId);
    const notices = await noticesOf("care.round_pending", everyoneA);
    expect(notices.map((row) => row.recipientUserId).sort()).toEqual(
      [ids.kine.userId, ids.kineNoEmail.userId].sort(),
    );
    expect(notices.find((row) => row.recipientUserId === ids.kineNoEmail.userId)).toMatchObject({
      title: "Te faltan 2 evoluciones de esta semana",
    });
    expect(notices.find((row) => row.recipientUserId === ids.kine.userId)).toMatchObject({
      organizationId: ids.orgA,
      title: "Te falta 1 evolución de esta semana",
      body: "Kinesiología: llevás 1 de 2 pacientes. La semana cierra el domingo.",
      link: "/evoluciones",
    });

    // La cuenta sin email tiene el aviso, pero no se le manda nada.
    const emails = sentTo(sender, await emailsOf(everyoneA));
    expect(emails.map((message) => message.to)).toEqual(await emailsOf([ids.kine.userId]));
    const [email] = emails as [EmailMessage];
    expect(email.subject).toBe("Esta semana te falta 1 evolución de Kinesiología");
    expect(email.text).toContain(`${APP_URL}/evoluciones`);
    for (const text of [email.text, email.html, ...notices.map((row) => row.body ?? "")]) {
      expect(text).not.toContain(PATIENT_LAST_NAME);
      expect(text).not.toContain("Texto clínico");
    }
    const [skipped] = await owner
      .select({ emailStatus: schema.weeklyReminders.emailStatus })
      .from(schema.weeklyReminders)
      .where(eq(schema.weeklyReminders.recipientUserId, ids.kineNoEmail.userId));
    expect(skipped?.emailStatus).toBe("skipped");
  });

  it("si corre otra vez la misma semana, no repite avisos ni emails", async () => {
    const sender = new MemoryEmailSender();
    await sendRoundReminders(deps(sender, THURSDAY));
    await sendRoundReminders(deps(sender, FRIDAY));
    const kines = [ids.kine.userId, ids.kineNoEmail.userId];
    expect(await noticesOf("care.round_pending", kines)).toHaveLength(2);
    expect(sentTo(sender, await emailsOf(kines))).toEqual([]);
    const rows = await owner
      .select({ id: schema.weeklyReminders.id })
      .from(schema.weeklyReminders)
      .where(inArray(schema.weeklyReminders.recipientUserId, kines));
    expect(rows).toHaveLength(2);
  });

  it("no cruza residencias: cada una avisa a los suyos con sus números", async () => {
    const [notice] = await noticesOf("care.round_pending", [ids.kineB.userId]);
    expect(notice).toMatchObject({
      organizationId: ids.orgB,
      title: "Te falta 1 evolución de esta semana",
      body: "Kinesiología: llevás 0 de 1 pacientes. La semana cierra el domingo.",
    });
    // Desde la residencia B no se ven los recordatorios de A.
    const fromB = await withSystemTenant(app, ids.orgB, (tx) =>
      tx
        .select({ userId: schema.weeklyReminders.recipientUserId })
        .from(schema.weeklyReminders)
        .where(eq(schema.weeklyReminders.recipientUserId, ids.kine.userId)),
    );
    expect(fromB).toEqual([]);
  });

  it("si el email falla, el reintento lo manda una sola vez y no repite el aviso", async () => {
    // Otra semana: el jueves siguiente sigue faltando Bruno.
    const nextThursday = new Date("2026-12-17T13:00:00Z");
    let attempts = 0;
    const failing: EmailSender = {
      async send() {
        attempts += 1;
        throw new Error("SMTP caído");
      },
    };
    await expect(sendRoundReminders(deps(failing, nextThursday))).rejects.toThrow("SMTP caído");
    expect(attempts).toBeGreaterThan(0);
    const [pending] = await owner
      .select({ emailStatus: schema.weeklyReminders.emailStatus })
      .from(schema.weeklyReminders)
      .where(
        and(
          eq(schema.weeklyReminders.recipientUserId, ids.kine.userId),
          eq(schema.weeklyReminders.weekStart, "2026-12-14"),
        ),
      );
    expect(pending?.emailStatus).toBe("pending");

    const sender = new MemoryEmailSender();
    await sendRoundReminders(deps(sender, nextThursday));
    await sendRoundReminders(deps(sender, nextThursday));
    expect(sentTo(sender, await emailsOf([ids.kine.userId]))).toHaveLength(1);
    // Un aviso por semana: el de la semana del 07/12 y el de la del 14/12.
    expect(await noticesOf("care.round_pending", [ids.kine.userId])).toHaveLength(2);
  });
});

describe("Lunes: resumen de la semana anterior", () => {
  it("cuenta por profesional cuántos quedaron sin evolución", async () => {
    // El lunes a la mañana ya hay una de la semana nueva: no cuenta para la anterior.
    await evolve(ids.kine, ids.bruno, "2026-12-14", "08:00", MONDAY);
    const summaries = await withSystemTenant(app, ids.orgA, (tx) => lastWeekSummaries(tx, MONDAY));
    expect(summaries.map((row) => row.userId).sort()).toEqual(
      [ids.admin.userId, ids.master.userId].sort(),
    );
    const [summary] = summaries;
    expect(summary).toMatchObject({ weekStart: "2026-12-07", residents: 2 });
    const byName = Object.fromEntries(
      summary!.rows.map((row) => [row.professionalName, row.missing]),
    );
    // Pablo: le faltó Bruno (la anulada y la del domingo anterior no cuentan).
    expect(byName["Pablo Kine"]).toBe(1);
    expect(byName["Lucía Kine"]).toBe(2);
    expect(byName["Sofía Psico"]).toBe(0);
    // Sin profesionales con cuenta ni evoluciones, o desactivada: no aparece.
    expect(new Set(summary!.rows.map((row) => row.specialtyName))).toEqual(
      new Set(["Kinesiología", "Psicología"]),
    );
  });

  it("avisa y manda el email a Master y Administración, una sola vez", async () => {
    const sender = new MemoryEmailSender();
    await sendWeekSummaries(deps(sender, MONDAY));
    await sendWeekSummaries(deps(sender, new Date("2026-12-15T12:00:00Z")));

    const managers = [ids.admin.userId, ids.master.userId];
    const notices = await noticesOf("care.week_summary", [
      ...managers,
      ids.kine.userId,
      ids.carer.userId,
    ]);
    expect(notices.map((row) => row.recipientUserId).sort()).toEqual(managers.sort());
    expect(notices[0]).toMatchObject({
      organizationId: ids.orgA,
      title: "Evoluciones de la semana del lunes 07/12",
      body: "Sin evolución: Kinesiología (Lucía Kine) 2, Kinesiología (Pablo Kine) 1 (de 2 pacientes).",
      link: "/evoluciones",
    });
    const emails = sentTo(sender, await emailsOf(managers));
    expect(emails).toHaveLength(2);
    expect(emails[0]!.text).toContain("Kinesiología (Pablo Kine): 1 paciente sin evolución");
    expect(emails[0]!.text).toContain("Psicología (Sofía Psico): todos con evolución");
    for (const message of emails) {
      expect(message.text).not.toContain(PATIENT_LAST_NAME);
      expect(message.html).not.toContain(PATIENT_LAST_NAME);
    }
  });

  it("cada residencia resume lo suyo", async () => {
    const [notice] = await noticesOf("care.week_summary", [ids.adminB.userId]);
    expect(notice).toMatchObject({
      organizationId: ids.orgB,
      body: "Sin evolución: Kinesiología (Beatriz Kine) 1 (de 1 paciente).",
    });
  });
});

describe("Permisos en la base", () => {
  it("una persona no puede leer ni crear recordatorios: solo el sistema", async () => {
    const asAdmin = await withTenant(app, ids.admin, (tx) =>
      tx.select({ id: schema.weeklyReminders.id }).from(schema.weeklyReminders),
    );
    expect(asAdmin).toEqual([]);
    await expect(
      withTenant(app, ids.admin, (tx) =>
        tx.insert(schema.weeklyReminders).values({
          organizationId: ids.orgA,
          recipientUserId: ids.admin.userId,
          kind: "week_summary",
          weekStart: "2026-11-30",
          payload: {},
        }),
      ),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });

  it("el rol del worker no lee la tabla: recorre las residencias con la función de 0031", async () => {
    await expect(worker.execute(sql`select count(*) from weekly_reminders`)).rejects.toMatchObject({
      cause: { code: "42501" },
    });
  });

  it("nadie puede borrarlos", async () => {
    await expect(
      withSystemTenant(app, ids.orgA, (tx) =>
        tx
          .delete(schema.weeklyReminders)
          .where(eq(schema.weeklyReminders.organizationId, ids.orgA)),
      ),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});
