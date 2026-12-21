import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import * as schema from "@/db/schema";
import {
  countMyTasks,
  listMyTasks,
  listResidentTasks,
  taskAssigneeOptions,
  type MyTasksOptions,
} from "@/features/tasks/queries";
import { taskSchema } from "@/features/tasks/schemas";
import { cancelTask, completeTask, createTask, undoTaskCompletion } from "@/features/tasks/service";
import { createDb, createPool } from "@/lib/db/client";
import { withTenant, type TenantContext } from "@/lib/db/tenant";
import { CONCURRENT_CHANGE_MESSAGE } from "@/lib/errors";

import { domainError, pgErrorCode, resident, setupOrg, type TestOrg } from "./support/fixtures";

// Tareas con responsable (B4, docs/decisions/0036): crear, que aparezcan el
// día y el turno que tocan a quien corresponde, marcarlas hechas una vez,
// cancelarlas, permisos y RLS entre residencias (tasks y task_completions).
// Datos ficticios.

const { ownerUrl, appUrl } = inject("databaseUrls");
const ownerPool = createPool(ownerUrl, { application_name: "pruebas-tareas-dueno" });
const appPool = createPool(appUrl, { application_name: "pruebas-tareas-app" });
const owner = createDb(ownerPool);
const app = createDb(appPool);

// Miércoles 09/12/2026 12:00 en Argentina (turno Mañana, 06 a 14).
const NOW = new Date("2026-12-09T15:00:00Z");
// Jueves 10/12/2026 03:00 en Argentina (turno Noche que empezó el 09).
const NIGHT = new Date("2026-12-10T06:00:00Z");

let orgA: TestOrg;
let orgB: TestOrg;
let ana: string;
let beto: string;
let egresada: string;
let deB: string;
let shiftsA: Record<string, string>;
let shiftsB: Record<string, string>;

const form = (values: Record<string, string>) =>
  taskSchema.parse({
    title: "Cambiar de posición",
    notes: "",
    recurrence: "daily",
    startsOn: "2026-12-09",
    shiftId: "",
    assignee: `role:${orgA.roles.asistente}`,
    ...values,
  });

function create(
  person: TenantContext,
  residentId: string,
  values: Record<string, string> = {},
  clientRequestId: string | null = null,
) {
  return withTenant(app, person, (tx) =>
    createTask(tx, person, { ...form(values), residentId, clientRequestId }, NOW),
  );
}

/** Lo que ve una persona en «Tareas del turno» un día dado (y la cuenta, que coincide). */
async function pendingFor(
  org: TestOrg,
  person: TenantContext,
  role: keyof TestOrg["roles"],
  today: string,
  current: MyTasksOptions["current"] = null,
) {
  const options = {
    siteId: org.siteId,
    userId: person.userId,
    roleId: org.roles[role],
    today,
    current,
  };
  const rows = await withTenant(app, person, (tx) => listMyTasks(tx, options));
  const counted = await withTenant(app, person, (tx) => countMyTasks(tx, options));
  expect(counted).toBe(rows.length);
  return rows.map((row) => row.title).sort();
}

async function shiftIds(organizationId: string): Promise<Record<string, string>> {
  const rows = await owner
    .select({ id: schema.shifts.id, name: schema.shifts.name })
    .from(schema.shifts)
    .where(eq(schema.shifts.organizationId, organizationId));
  return Object.fromEntries(rows.map((row) => [row.name, row.id]));
}

beforeAll(async () => {
  [orgA, orgB] = await Promise.all([
    setupOrg(owner, "Residencia A (tareas)"),
    setupOrg(owner, "Residencia B (tareas)"),
  ]);
  ana = await resident(owner, orgA, { firstName: "Ana" });
  beto = await resident(owner, orgA, { firstName: "Beto" });
  egresada = await resident(owner, orgA, { firstName: "Berta", status: "discharged" });
  deB = await resident(owner, orgB, { firstName: "Carla" });
  [shiftsA, shiftsB] = await Promise.all([
    shiftIds(orgA.organizationId),
    shiftIds(orgB.organizationId),
  ]);
});

afterAll(async () => {
  await Promise.all([ownerPool.end(), appPool.end()]);
});

describe("Crear una tarea", () => {
  it("Profesional la crea; queda auditada sin el texto y le aparece al rol responsable", async () => {
    const id = await create(orgA.kinesiologist, ana, { title: "Hidratar cada 2 horas" });
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, id));
    expect(audit).toMatchObject({
      action: "task.created",
      entityType: "task",
      actorUserId: orgA.kinesiologist.userId,
      metadata: { residentId: ana, recurrence: "daily", assignee: "role", withShift: false },
    });
    expect(JSON.stringify(audit)).not.toContain("Hidratar");
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-09")).toEqual([
      "Hidratar cada 2 horas",
    ]);
    expect(await pendingFor(orgA, orgA.kinesiologist, "profesional", "2026-12-09")).toEqual([]);
    const [task] = await withTenant(app, orgA.carer, (tx) => listResidentTasks(tx, ana));
    expect(task).toMatchObject({ id, assigneeName: "Asistente", lastDoneOn: null });
  });

  it("el mismo formulario dos veces no duplica", async () => {
    const clientRequestId = randomUUID();
    const first = await create(orgA.admin, beto, { title: "Pesar" }, clientRequestId);
    expect(await create(orgA.admin, beto, { title: "Pesar" }, clientRequestId)).toBe(first);
    const rows = await owner.select().from(schema.tasks).where(eq(schema.tasks.residentId, beto));
    expect(rows).toHaveLength(1);
  });

  it("valida fecha, turno, responsable y paciente", async () => {
    expect(await domainError(create(orgA.admin, ana, { startsOn: "2026-12-08" }))).toBe(
      "La fecha no puede ser pasada.",
    );
    expect(await domainError(create(orgA.admin, ana, { shiftId: shiftsB["Mañana"]! }))).toBe(
      "Elegí un turno de la lista.",
    );
    expect(
      await domainError(create(orgA.admin, ana, { assignee: `user:${orgB.carer.userId}` })),
    ).toBe("Elegí a alguien del personal.");
    expect(await domainError(create(orgA.admin, ana, { assignee: `role:${randomUUID()}` }))).toBe(
      "Elegí un rol de la lista.",
    );
    expect(await domainError(create(orgA.admin, egresada))).toBe(
      "Ese paciente no está activo: no se le pueden crear tareas.",
    );
    const options = await withTenant(app, orgA.admin, (tx) => taskAssigneeOptions(tx));
    expect(options.roles.map((role) => role.roleId).sort()).toEqual(
      Object.values(orgA.roles).sort(),
    );
    expect(options.people.map((person) => person.userId)).toContain(orgA.carer.userId);
    expect(options.people.map((person) => person.userId)).not.toContain(orgB.carer.userId);
  });
});

describe("Qué día y qué turno toca", () => {
  it("una semanal aparece el mismo día de cada semana; una de una vez, solo ese día", async () => {
    // Miércoles 09/12.
    await create(orgA.admin, beto, {
      title: "Control de uñas",
      recurrence: "weekly",
      assignee: `user:${orgA.psychologist.userId}`,
    });
    await create(orgA.admin, beto, {
      title: "Llevar al odontólogo",
      recurrence: "once",
      startsOn: "2026-12-11",
      assignee: `user:${orgA.psychologist.userId}`,
    });
    const days: [string, string[]][] = [
      ["2026-12-09", ["Control de uñas"]],
      ["2026-12-10", []],
      ["2026-12-11", ["Llevar al odontólogo"]],
      ["2026-12-16", ["Control de uñas"]],
      ["2026-12-18", []],
    ];
    for (const [day, expected] of days) {
      expect(await pendingFor(orgA, orgA.psychologist, "profesional", day), day).toEqual(expected);
    }
  });

  it("una con turno aparece solo en ese turno, contada a la fecha en que empezó", async () => {
    await create(orgA.admin, ana, {
      title: "Ronda nocturna",
      shiftId: shiftsA["Noche"]!,
      assignee: `user:${orgA.carer.userId}`,
    });
    const night = { shiftId: shiftsA["Noche"]!, shiftDate: "2026-12-09" };
    const morning = { shiftId: shiftsA["Mañana"]!, shiftDate: "2026-12-10" };
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-10", night)).toContain(
      "Ronda nocturna",
    );
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-10", morning)).not.toContain(
      "Ronda nocturna",
    );
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-10")).not.toContain(
      "Ronda nocturna",
    );
    // Hecha a las 3 de la mañana, cuenta para el turno que empezó el 09.
    const [task] = await owner
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.title, "Ronda nocturna"));
    const done = await withTenant(app, orgA.carer, (tx) =>
      completeTask(tx, orgA.carer, task!.id, NIGHT),
    );
    expect(done).toEqual({ residentId: ana, occurrenceOn: "2026-12-09" });
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-10", night)).not.toContain(
      "Ronda nocturna",
    );
    // A las 12 del mediodía es otro turno: no se puede marcar.
    expect(
      await domainError(
        withTenant(app, orgA.carer, (tx) => completeTask(tx, orgA.carer, task!.id, NOW)),
      ),
    ).toBe("Esta tarea es de otro turno.");
  });
});

describe("Marcar hecha y cancelar", () => {
  it("Asistente la marca hecha: queda quién y cuándo, una vez por día", async () => {
    const [task] = await owner
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.title, "Hidratar cada 2 horas"));
    await withTenant(app, orgA.carer, (tx) => completeTask(tx, orgA.carer, task!.id, NOW));
    const [completion] = await owner
      .select()
      .from(schema.taskCompletions)
      .where(eq(schema.taskCompletions.taskId, task!.id));
    expect(completion).toMatchObject({
      occurrenceOn: "2026-12-09",
      completedBy: orgA.carer.userId,
      completedAt: NOW,
    });
    expect(
      await domainError(
        withTenant(app, orgA.carer, (tx) => completeTask(tx, orgA.carer, task!.id, NOW)),
      ),
    ).toBe("Esa tarea ya estaba hecha.");
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-09")).not.toContain(
      "Hidratar cada 2 horas",
    );
    // Al día siguiente vuelve a tocar.
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-10")).toContain(
      "Hidratar cada 2 horas",
    );
    const [row] = await withTenant(app, orgA.admin, (tx) =>
      listResidentTasks(tx, ana).then((rows) => rows.filter((item) => item.id === task!.id)),
    );
    expect(row).toMatchObject({ lastDoneOn: "2026-12-09", lastDoneByName: "Jorge Suárez" });
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, task!.id),
          eq(schema.auditEvents.action, "task.completed"),
        ),
      );
    expect(audit!.metadata).toEqual({ residentId: ana, occurrenceOn: "2026-12-09" });
  });

  it("una de otro día no se marca", async () => {
    const [task] = await owner
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.title, "Llevar al odontólogo"));
    expect(
      await domainError(
        withTenant(app, orgA.psychologist, (tx) =>
          completeTask(tx, orgA.psychologist, task!.id, NOW),
        ),
      ),
    ).toBe("Esta tarea no toca hoy.");
  });

  it("la cancela quien la creó o Administración; cancelada, no aparece ni se marca", async () => {
    const id = await create(orgA.kinesiologist, ana, { title: "Caminar por el patio" });
    for (const person of [orgA.psychologist, orgA.carer]) {
      expect(
        await domainError(
          withTenant(app, person, (tx) => cancelTask(tx, person, id, { cancelReason: "No" })),
        ),
      ).toBe("Solo la puede cancelar quien la creó o Administración.");
    }
    await withTenant(app, orgA.kinesiologist, (tx) =>
      cancelTask(tx, orgA.kinesiologist, id, { cancelReason: "Indicación médica" }),
    );
    const [row] = await owner.select().from(schema.tasks).where(eq(schema.tasks.id, id));
    expect(row).toMatchObject({
      cancelledBy: orgA.kinesiologist.userId,
      cancelReason: "Indicación médica",
    });
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-09")).not.toContain(
      "Caminar por el patio",
    );
    expect(
      (await withTenant(app, orgA.admin, (tx) => listResidentTasks(tx, ana))).map((t) => t.id),
    ).not.toContain(id);
    expect(
      await domainError(withTenant(app, orgA.carer, (tx) => completeTask(tx, orgA.carer, id, NOW))),
    ).toBe("Esa tarea no existe o está cancelada.");
    expect(
      await domainError(
        withTenant(app, orgA.admin, (tx) => cancelTask(tx, orgA.admin, id, { cancelReason: "x" })),
      ),
    ).toBe("Esa tarea no existe o ya está cancelada.");

    const other = await create(orgA.kinesiologist, ana, { title: "Leer el diario" });
    await withTenant(app, orgA.admin, (tx) =>
      cancelTask(tx, orgA.admin, other, { cancelReason: "Ya no hace falta" }),
    );
    const [audit] = await owner
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, other),
          eq(schema.auditEvents.action, "task.cancelled"),
        ),
      );
    expect(audit).toMatchObject({ actorUserId: orgA.admin.userId, metadata: { residentId: ana } });
  });
});

describe("La lista de la ficha (revisión de R3)", () => {
  it("no muestra las de una vez hechas hace más de 7 días, sí las que se repiten", async () => {
    const lia = await resident(owner, orgA, { firstName: "Lía" });
    const daily = await create(orgA.admin, lia, { title: "Hidratar" });
    // La del odontólogo se creó y se hizo 8 días antes de NOW.
    const earlier = new Date(NOW.getTime() - 8 * 24 * 3600 * 1000);
    const once = await withTenant(app, orgA.admin, (tx) =>
      createTask(
        tx,
        orgA.admin,
        {
          ...form({ title: "Llevar al odontólogo", recurrence: "once", startsOn: "2026-12-01" }),
          residentId: lia,
          clientRequestId: null,
        },
        earlier,
      ),
    );
    const recent = await create(orgA.admin, lia, {
      title: "Llamar a la familia",
      recurrence: "once",
    });
    await withTenant(app, orgA.carer, (tx) => completeTask(tx, orgA.carer, once, earlier));
    await withTenant(app, orgA.carer, (tx) => completeTask(tx, orgA.carer, recent, NOW));

    const ids = (await withTenant(app, orgA.admin, (tx) => listResidentTasks(tx, lia, NOW))).map(
      (task) => task.id,
    );
    expect(ids).toContain(daily);
    expect(ids).toContain(recent);
    expect(ids).not.toContain(once);
  });
});

describe("Deshacer «hecha» (0038)", () => {
  /** Por defecto, la persona ve en pantalla la marca de NOW. */
  const undo = (
    person: TenantContext,
    taskId: string,
    { shown = { occurrenceOn: "2026-12-09", completedAt: NOW }, now = NOW } = {},
  ) => withTenant(app, person, (tx) => undoTaskCompletion(tx, person, taskId, shown, now));
  const complete = (person: TenantContext, taskId: string, now = NOW) =>
    withTenant(app, person, (tx) => completeTask(tx, person, taskId, now));
  const completion = async (taskId: string) => {
    const [row] = await owner
      .select()
      .from(schema.taskCompletions)
      .where(eq(schema.taskCompletions.taskId, taskId));
    return row!;
  };
  const undoAudits = (taskId: string) =>
    owner
      .select({ metadata: schema.auditEvents.metadata, userId: schema.auditEvents.actorUserId })
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityId, taskId),
          eq(schema.auditEvents.action, "task.completion_undone"),
        ),
      );

  it("quien la marcó la deshace: vuelve a estar para hacer y queda en la auditoría", async () => {
    const lola = await resident(owner, orgA, { firstName: "Lola" });
    const task = await create(orgA.admin, lola, { title: "Medir la glucemia" });
    await complete(orgA.carer, task);
    await undo(orgA.carer, task);

    expect(await completion(task)).toMatchObject({
      completedBy: orgA.carer.userId,
      undoneBy: orgA.carer.userId,
      undoneAt: NOW,
    });
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-09")).toContain(
      "Medir la glucemia",
    );
    const [row] = await withTenant(app, orgA.admin, (tx) =>
      listResidentTasks(tx, lola).then((rows) => rows.filter((item) => item.id === task)),
    );
    expect(row).toMatchObject({ lastDoneOn: null, lastDoneById: null });
    const [audit] = await undoAudits(task);
    expect(audit).toMatchObject({
      userId: orgA.carer.userId,
      metadata: { residentId: lola, occurrenceOn: "2026-12-09", markedBySamePerson: true },
    });

    // Se vuelve a marcar: la misma fila, a nombre de quien la hizo ahora.
    const later = new Date(NOW.getTime() + 30 * 60 * 1000);
    await complete(orgA.psychologist, task, later);
    expect(await completion(task)).toMatchObject({
      completedBy: orgA.psychologist.userId,
      completedAt: later,
      undoneAt: null,
      undoneBy: null,
    });
    expect(await pendingFor(orgA, orgA.carer, "asistente", "2026-12-09")).not.toContain(
      "Medir la glucemia",
    );
    expect(await domainError(complete(orgA.carer, task))).toBe("Esa tarea ya estaba hecha.");
  });

  it("otra persona no la deshace; Administración sí", async () => {
    const tito = await resident(owner, orgA, { firstName: "Tito" });
    const task = await create(orgA.admin, tito, { title: "Acompañar al baño" });
    expect(await domainError(undo(orgA.carer, task))).toBe("Esa tarea no está marcada como hecha.");
    await complete(orgA.carer, task);
    expect(await domainError(undo(orgA.psychologist, task))).toBe(
      "Solo la puede deshacer quien la marcó o Administración.",
    );
    expect((await completion(task)).undoneAt).toBeNull();
    await undo(orgA.admin, task);
    expect(await completion(task)).toMatchObject({ undoneBy: orgA.admin.userId });
    const [audit] = await undoAudits(task);
    expect(audit!.metadata).toMatchObject({ markedBySamePerson: false });
  });

  it("solo la de ahora: la de ayer queda como estaba", async () => {
    const pepa = await resident(owner, orgA, { firstName: "Pepa" });
    const daily = await create(orgA.admin, pepa, { title: "Cambiar de posición" });
    await complete(orgA.carer, daily);
    const tomorrow = new Date(NOW.getTime() + 24 * 3600 * 1000);
    // La pantalla quedó abierta desde ayer: no se deshace la de hoy ni la de ayer.
    await complete(orgA.carer, daily, tomorrow);
    expect(await domainError(undo(orgA.admin, daily, { now: tomorrow }))).toBe(
      CONCURRENT_CHANGE_MESSAGE,
    );
    const marks = await owner
      .select({
        on: schema.taskCompletions.occurrenceOn,
        undoneAt: schema.taskCompletions.undoneAt,
      })
      .from(schema.taskCompletions)
      .where(eq(schema.taskCompletions.taskId, daily))
      .orderBy(schema.taskCompletions.occurrenceOn);
    expect(marks).toEqual([
      { on: "2026-12-09", undoneAt: null },
      { on: "2026-12-10", undoneAt: null },
    ]);
  });

  it("si otra persona la volvió a marcar, no deshace la marca nueva", async () => {
    const nino = await resident(owner, orgA, { firstName: "Nino" });
    const task = await create(orgA.admin, nino, { title: "Llevar al jardín" });
    await complete(orgA.carer, task);
    await undo(orgA.carer, task);
    const later = new Date(NOW.getTime() + 10 * 60 * 1000);
    await complete(orgA.psychologist, task, later);
    // Administración tenía abierta la ficha con la primera marca.
    expect(await domainError(undo(orgA.admin, task))).toBe(CONCURRENT_CHANGE_MESSAGE);
    expect(await completion(task)).toMatchObject({
      completedBy: orgA.psychologist.userId,
      undoneAt: null,
    });
    await undo(orgA.admin, task, { shown: { occurrenceOn: "2026-12-09", completedAt: later } });
    expect(await completion(task)).toMatchObject({ undoneBy: orgA.admin.userId });
  });

  it("la base no deja deshacer lo de otro ni dejarlo a nombre de otra persona", async () => {
    const rita = await resident(owner, orgA, { firstName: "Rita" });
    const task = await create(orgA.admin, rita, { title: "Dar agua" });
    await complete(orgA.carer, task);
    // Profesional sin care.manage, directo contra la base: la política no le muestra la fila.
    const touched = await withTenant(app, orgA.psychologist, (tx) =>
      tx
        .update(schema.taskCompletions)
        .set({ undoneAt: NOW, undoneBy: orgA.psychologist.userId })
        .where(eq(schema.taskCompletions.taskId, task))
        .returning({ id: schema.taskCompletions.id }),
    );
    expect(touched).toHaveLength(0);
    // Quien la marcó no la puede dejar deshecha a nombre de otra persona.
    expect(
      await pgErrorCode(
        withTenant(app, orgA.carer, (tx) =>
          tx
            .update(schema.taskCompletions)
            .set({ undoneAt: NOW, undoneBy: orgA.admin.userId })
            .where(eq(schema.taskCompletions.taskId, task)),
        ),
      ),
    ).toBe("42501");
    // Ni cambiar quién la hizo o cuándo sin deshacerla (trigger de 0063).
    for (const [person, values] of [
      [orgA.admin, { completedBy: orgA.admin.userId }],
      [orgA.carer, { completedAt: new Date(NOW.getTime() - 3600 * 1000) }],
    ] as const) {
      expect(
        await pgErrorCode(
          withTenant(app, person, (tx) =>
            tx
              .update(schema.taskCompletions)
              .set(values)
              .where(eq(schema.taskCompletions.taskId, task)),
          ),
        ),
      ).toBe("42501");
    }
    // Ni una columna a medias (la base exige quién y cuándo juntos).
    expect(
      await pgErrorCode(
        owner
          .update(schema.taskCompletions)
          .set({ undoneAt: NOW })
          .where(eq(schema.taskCompletions.taskId, task)),
      ),
    ).toBe("23514");
    expect((await completion(task)).undoneAt).toBeNull();
  });
});

describe("Permisos y residencias", () => {
  it("Asistente no crea tareas; nadie borra ni edita lo hecho", async () => {
    expect(await pgErrorCode(create(orgA.carer, ana))).toBe("42501");
    const [task] = await owner
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.residentId, ana))
      .limit(1);
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.delete(schema.tasks).where(eq(schema.tasks.id, task!.id)),
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.update(schema.tasks).set({ title: "Otra cosa" }).where(eq(schema.tasks.id, task!.id)),
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx.delete(schema.taskCompletions).where(eq(schema.taskCompletions.taskId, task!.id)),
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        withTenant(app, orgA.admin, (tx) =>
          tx
            .update(schema.taskCompletions)
            .set({ occurrenceOn: "2026-12-01" })
            .where(eq(schema.taskCompletions.taskId, task!.id)),
        ),
      ),
    ).toBe("42501");
  });

  it("una residencia no ve, no marca ni cuelga tareas de otra", async () => {
    const [task] = await owner
      .select({ id: schema.tasks.id })
      .from(schema.tasks)
      .where(eq(schema.tasks.title, "Hidratar cada 2 horas"));
    expect(await withTenant(app, orgB.admin, (tx) => listResidentTasks(tx, ana))).toEqual([]);
    expect(
      await withTenant(app, orgB.admin, (tx) => tx.select().from(schema.taskCompletions)),
    ).toEqual([]);
    expect(
      await domainError(
        withTenant(app, orgB.carer, (tx) => completeTask(tx, orgB.carer, task!.id, NOW)),
      ),
    ).toBe("Esa tarea no existe o está cancelada.");
    expect(
      await pgErrorCode(
        withTenant(app, orgB.carer, (tx) =>
          tx.insert(schema.taskCompletions).values({
            organizationId: orgB.organizationId,
            taskId: task!.id,
            occurrenceOn: "2026-12-11",
            completedBy: orgB.carer.userId,
          }),
        ),
      ),
    ).toBe("23503");
    expect(
      await pgErrorCode(
        withTenant(app, orgB.admin, (tx) =>
          tx.insert(schema.tasks).values({
            organizationId: orgB.organizationId,
            siteId: orgB.siteId,
            residentId: ana,
            title: "Intrusa",
            recurrence: "daily",
            startsOn: "2026-12-09",
            assigneeRoleId: orgB.roles.asistente,
            createdBy: orgB.admin.userId,
          }),
        ),
      ),
    ).toBe("23503");
    // Con el sitio de A, el Asistente de B no ve nada.
    expect(
      await withTenant(app, orgB.carer, (tx) =>
        listMyTasks(tx, {
          siteId: orgA.siteId,
          userId: orgB.carer.userId,
          roleId: orgB.roles.asistente,
          today: "2026-12-09",
          current: null,
        }),
      ),
    ).toEqual([]);
    // Lo de B queda en B.
    await create(orgB.admin, deB, {
      title: "Tarea de B",
      assignee: `role:${orgB.roles.asistente}`,
    });
    expect(await pendingFor(orgB, orgB.carer, "asistente", "2026-12-09")).toEqual(["Tarea de B"]);
  });
});
