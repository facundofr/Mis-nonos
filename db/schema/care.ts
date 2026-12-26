import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { appRole, createdAt, primaryId, updatedAt } from "./_shared";
import { users } from "./auth";
import { residents } from "./residents";
import { organizations, sites } from "./tenancy";

/*
 * Seguimiento del cuidado (fase 2 adelantada, docs/decisions/0017):
 * especialidades, profesionales, atenciones (incluidas las de enfermería) y
 * registro de emergencias. Módulo "care".
 *
 * Son datos de salud: además de can() en la app, la base exige el permiso
 * en sus políticas (como el abono, 12.10). Nada se borra: las especialidades
 * y los profesionales se desactivan, las atenciones se anulan con motivo y
 * las emergencias se cierran.
 */

const organizationId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "restrict" });

const inOrg = sql`organization_id = (select app.current_org_id())`;
const systemOr = (permission: string) =>
  sql`((select app.current_user_id()) is null or (select app.current_user_can(${sql.raw(`'${permission}'`)})))`;

/** Misma residencia y el permiso: uno para leer y otro para escribir. */
function carePolicies(table: string, read: string, write: string) {
  return [
    pgPolicy(`${table}_select`, {
      for: "select",
      to: appRole,
      using: sql`${inOrg} and ${systemOr(read)}`,
    }),
    pgPolicy(`${table}_insert`, {
      for: "insert",
      to: appRole,
      withCheck: sql`${inOrg} and ${systemOr(write)}`,
    }),
    pgPolicy(`${table}_update`, {
      for: "update",
      to: appRole,
      using: sql`${inOrg} and ${systemOr(write)}`,
      withCheck: sql`${inOrg} and ${systemOr(write)}`,
    }),
  ];
}

export const SPECIALTY_NAME_MAX_LENGTH = 60;
export const CARE_TEXT_MAX_LENGTH = 2000;
/** Observaciones e indicaciones de una atención: una evolución de psicología puede ser larga (0026). */
export const ENCOUNTER_TEXT_MAX_LENGTH = 4000;
export const CARE_SHORT_TEXT_MAX_LENGTH = 200;

/** Especialidades (8.7): catálogo de la residencia. */
export const specialties = pgTable(
  "specialties",
  {
    id: primaryId(),
    organizationId: organizationId(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("specialties_organization_name_unique").on(t.organizationId, t.name),
    unique("specialties_id_organization_unique").on(t.id, t.organizationId),
    check(
      "specialties_name_check",
      sql`length(trim(${t.name})) between 1 and ${sql.raw(String(SPECIALTY_NAME_MAX_LENGTH))}`,
    ),
    ...carePolicies("specialties", "care.read", "care.manage"),
  ],
);

/** Frases frecuentes de una evolución: cortas, para sumar al texto con un toque. */
export const EVOLUTION_SNIPPET_MAX_LENGTH = 200;

/**
 * Frases frecuentes por especialidad (D14 del roadmap): las arma
 * Administración en Configuración y aparecen como botones sobre el texto de
 * la evolución. No son datos de un paciente. No se borran: se desactivan.
 */
export const evolutionSnippets = pgTable(
  "evolution_snippets",
  {
    id: primaryId(),
    organizationId: organizationId(),
    specialtyId: uuid("specialty_id").notNull(),
    text: text("text").notNull(),
    position: integer("position").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("evolution_snippets_specialty_idx").on(t.specialtyId, t.position),
    unique("evolution_snippets_specialty_text_unique").on(t.organizationId, t.specialtyId, t.text),
    foreignKey({
      name: "evolution_snippets_specialty_organization_fk",
      columns: [t.specialtyId, t.organizationId],
      foreignColumns: [specialties.id, specialties.organizationId],
    }).onDelete("restrict"),
    check(
      "evolution_snippets_text_check",
      sql`length(trim(${t.text})) between 1 and ${sql.raw(String(EVOLUTION_SNIPPET_MAX_LENGTH))}`,
    ),
    // Las leen quienes evolucionan; las arma quien gestiona el cuidado.
    ...carePolicies("evolution_snippets", "care.read", "care.manage"),
  ],
);

/**
 * Profesionales (8.6, 5.10): internos o externos, sin usuario. El personal
 * carga lo que informan.
 */
export const professionals = pgTable(
  "professionals",
  {
    id: primaryId(),
    organizationId: organizationId(),
    specialtyId: uuid("specialty_id").notNull(),
    name: text("name").notNull(),
    // "internal" (de la residencia) o "external".
    kind: text("kind").notNull().default("external"),
    licenseNumber: text("license_number"),
    phone: text("phone"),
    institution: text("institution"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("professionals_specialty_idx").on(t.specialtyId),
    unique("professionals_id_organization_unique").on(t.id, t.organizationId),
    foreignKey({
      name: "professionals_specialty_organization_fk",
      columns: [t.specialtyId, t.organizationId],
      foreignColumns: [specialties.id, specialties.organizationId],
    }).onDelete("restrict"),
    check("professionals_kind_check", sql`${t.kind} in ('internal', 'external')`),
    check(
      "professionals_name_check",
      sql`length(trim(${t.name})) between 1 and ${sql.raw(String(CARE_SHORT_TEXT_MAX_LENGTH))}`,
    ),
    ...carePolicies("professionals", "care.read", "care.manage"),
  ],
);

/**
 * Atenciones y visitas (8.7, 6.11), también las de enfermería. No se
 * corrigen: quedan con la autoría de quien las registró (5.7) y, si hubo un
 * error, se anulan con motivo y se registran de nuevo.
 */
export const careEncounters = pgTable(
  "care_encounters",
  {
    id: primaryId(),
    organizationId: organizationId(),
    siteId: uuid("site_id").notNull(),
    residentId: uuid("resident_id").notNull(),
    specialtyId: uuid("specialty_id").notNull(),
    // Nulo: la atendió quien la registra (por ejemplo, enfermería del turno).
    professionalId: uuid("professional_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    // "in_house" (en la residencia) o "external".
    location: text("location").notNull().default("in_house"),
    reason: text("reason").notNull(),
    notes: text("notes"),
    instructions: text("instructions"),
    nextControlOn: date("next_control_on", { mode: "string" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "restrict" }),
    voidReason: text("void_reason"),
    // Id que genera el formulario: reenviar el mismo formulario (reintento
    // con mala señal) no duplica la atención (B2 de la auditoría). Nulo en
    // las filas anteriores a la migración 0044.
    clientRequestId: uuid("client_request_id"),
  },
  (t) => [
    uniqueIndex("care_encounters_client_request_unique")
      .on(t.organizationId, t.clientRequestId)
      .where(sql`${t.clientRequestId} is not null`),
    index("care_encounters_site_occurred_idx").on(t.siteId, t.occurredAt, t.id),
    index("care_encounters_resident_specialty_idx").on(t.residentId, t.specialtyId, t.occurredAt),
    index("care_encounters_specialty_occurred_idx").on(t.specialtyId, t.occurredAt),
    unique("care_encounters_id_organization_unique").on(t.id, t.organizationId),
    foreignKey({
      name: "care_encounters_site_organization_fk",
      columns: [t.siteId, t.organizationId],
      foreignColumns: [sites.id, sites.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "care_encounters_resident_organization_fk",
      columns: [t.residentId, t.organizationId],
      foreignColumns: [residents.id, residents.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "care_encounters_specialty_organization_fk",
      columns: [t.specialtyId, t.organizationId],
      foreignColumns: [specialties.id, specialties.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "care_encounters_professional_organization_fk",
      columns: [t.professionalId, t.organizationId],
      foreignColumns: [professionals.id, professionals.organizationId],
    }).onDelete("restrict"),
    check("care_encounters_location_check", sql`${t.location} in ('in_house', 'external')`),
    check(
      "care_encounters_reason_check",
      sql`length(trim(${t.reason})) between 1 and ${sql.raw(String(CARE_SHORT_TEXT_MAX_LENGTH))}`,
    ),
    check(
      "care_encounters_texts_check",
      sql`(${t.notes} is null or length(${t.notes}) <= ${sql.raw(String(ENCOUNTER_TEXT_MAX_LENGTH))})
        and (${t.instructions} is null or length(${t.instructions}) <= ${sql.raw(String(ENCOUNTER_TEXT_MAX_LENGTH))})`,
    ),
    // Anular exige quién, cuándo y por qué, juntos.
    check(
      "care_encounters_void_check",
      sql`(${t.voidedAt} is null and ${t.voidedBy} is null and ${t.voidReason} is null)
        or (${t.voidedAt} is not null and ${t.voidedBy} is not null and length(trim(${t.voidReason})) between 1 and ${sql.raw(String(CARE_SHORT_TEXT_MAX_LENGTH))})`,
    ),
    ...carePolicies("care_encounters", "care.read", "care.record"),
  ],
);

/**
 * Emergencias registradas (6.9, paso 5): hora, qué pasó, a quién se llamó y
 * si hubo traslado. Quedan abiertas hasta que alguien las cierra con el
 * resultado.
 */
export const emergencies = pgTable(
  "emergencies",
  {
    id: primaryId(),
    organizationId: organizationId(),
    siteId: uuid("site_id").notNull(),
    residentId: uuid("resident_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    description: text("description").notNull(),
    calls: text("calls"),
    transferred: boolean("transferred").notNull().default(false),
    transferDestination: text("transfer_destination"),
    // "open" o "closed".
    status: text("status").notNull().default("open"),
    outcome: text("outcome"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by").references(() => users.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    // Ver care_encounters.client_request_id.
    clientRequestId: uuid("client_request_id"),
  },
  (t) => [
    uniqueIndex("emergencies_client_request_unique")
      .on(t.organizationId, t.clientRequestId)
      .where(sql`${t.clientRequestId} is not null`),
    index("emergencies_site_started_idx").on(t.siteId, t.startedAt, t.id),
    index("emergencies_resident_started_idx").on(t.residentId, t.startedAt),
    index("emergencies_open_idx")
      .on(t.siteId, t.startedAt)
      .where(sql`${t.status} = 'open'`),
    unique("emergencies_id_organization_unique").on(t.id, t.organizationId),
    foreignKey({
      name: "emergencies_site_organization_fk",
      columns: [t.siteId, t.organizationId],
      foreignColumns: [sites.id, sites.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "emergencies_resident_organization_fk",
      columns: [t.residentId, t.organizationId],
      foreignColumns: [residents.id, residents.organizationId],
    }).onDelete("restrict"),
    check("emergencies_status_check", sql`${t.status} in ('open', 'closed')`),
    check(
      "emergencies_description_check",
      sql`length(trim(${t.description})) between 1 and ${sql.raw(String(CARE_TEXT_MAX_LENGTH))}`,
    ),
    check(
      "emergencies_texts_check",
      sql`(${t.calls} is null or length(${t.calls}) <= ${sql.raw(String(CARE_TEXT_MAX_LENGTH))})
        and (${t.outcome} is null or length(${t.outcome}) <= ${sql.raw(String(CARE_TEXT_MAX_LENGTH))})
        and (${t.transferDestination} is null or length(${t.transferDestination}) <= ${sql.raw(String(CARE_SHORT_TEXT_MAX_LENGTH))})`,
    ),
    // Solo hay destino si hubo traslado.
    check("emergencies_transfer_check", sql`${t.transferred} or ${t.transferDestination} is null`),
    // Cerrada = quién y cuándo, juntos.
    check(
      "emergencies_closed_check",
      sql`(${t.status} = 'open' and ${t.closedAt} is null and ${t.closedBy} is null)
        or (${t.status} = 'closed' and ${t.closedAt} is not null and ${t.closedBy} is not null)`,
    ),
    ...carePolicies("emergencies", "emergencies.manage", "emergencies.manage"),
  ],
);

/**
 * Límites de carga de un control (B2 del roadmap): fuera de estos números es
 * un error de tipeo, no un valor clínico. Los rangos de referencia (qué es
 * normal) están en features/vitals/ranges.ts (docs/decisions/0033).
 */
export const VITAL_LIMITS = {
  weightKg: { min: 20, max: 250 },
  systolic: { min: 50, max: 300 },
  diastolic: { min: 20, max: 200 },
  heartRate: { min: 20, max: 250 },
  temperatureC: { min: 30, max: 45 },
  spo2: { min: 50, max: 100 },
  glucoseMgDl: { min: 20, max: 800 },
} as const;

export const VITAL_NOTES_MAX_LENGTH = 200;

const between = (column: unknown, key: keyof typeof VITAL_LIMITS) =>
  sql`(${column} is null or ${column} between ${sql.raw(String(VITAL_LIMITS[key].min))} and ${sql.raw(String(VITAL_LIMITS[key].max))})`;

/**
 * Signos vitales y controles (8.9, B2 del roadmap): peso, presión, pulso,
 * temperatura, saturación y glucemia de una toma. Todos opcionales, pero al
 * menos uno. Como las atenciones, no se corrigen: se anulan con motivo.
 * Módulo "care"; la base exige vitals.read para leer y vitals.record para
 * escribir.
 */
export const vitalSigns = pgTable(
  "vital_signs",
  {
    id: primaryId(),
    organizationId: organizationId(),
    siteId: uuid("site_id").notNull(),
    residentId: uuid("resident_id").notNull(),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    weightKg: numeric("weight_kg", { precision: 5, scale: 1, mode: "number" }),
    systolic: integer("systolic"),
    diastolic: integer("diastolic"),
    heartRate: integer("heart_rate"),
    temperatureC: numeric("temperature_c", { precision: 3, scale: 1, mode: "number" }),
    spo2: integer("spo2"),
    glucoseMgDl: integer("glucose_mg_dl"),
    notes: text("notes"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "restrict" }),
    voidReason: text("void_reason"),
    // Ver care_encounters.client_request_id (0028).
    clientRequestId: uuid("client_request_id"),
  },
  (t) => [
    uniqueIndex("vital_signs_client_request_unique")
      .on(t.organizationId, t.clientRequestId)
      .where(sql`${t.clientRequestId} is not null`),
    index("vital_signs_resident_measured_idx").on(t.residentId, t.measuredAt),
    index("vital_signs_site_measured_idx").on(t.siteId, t.measuredAt),
    unique("vital_signs_id_organization_unique").on(t.id, t.organizationId),
    foreignKey({
      name: "vital_signs_site_organization_fk",
      columns: [t.siteId, t.organizationId],
      foreignColumns: [sites.id, sites.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "vital_signs_resident_organization_fk",
      columns: [t.residentId, t.organizationId],
      foreignColumns: [residents.id, residents.organizationId],
    }).onDelete("restrict"),
    // Al menos una medida.
    check(
      "vital_signs_some_value_check",
      sql`num_nonnulls(${t.weightKg}, ${t.systolic}, ${t.diastolic}, ${t.heartRate}, ${t.temperatureC}, ${t.spo2}, ${t.glucoseMgDl}) > 0`,
    ),
    // La presión va completa: máxima y mínima, y la máxima es mayor.
    check(
      "vital_signs_pressure_check",
      sql`(${t.systolic} is null) = (${t.diastolic} is null) and (${t.systolic} is null or ${t.systolic} > ${t.diastolic})`,
    ),
    check(
      "vital_signs_limits_check",
      sql`${between(t.weightKg, "weightKg")} and ${between(t.systolic, "systolic")}
        and ${between(t.diastolic, "diastolic")} and ${between(t.heartRate, "heartRate")}
        and ${between(t.temperatureC, "temperatureC")} and ${between(t.spo2, "spo2")}
        and ${between(t.glucoseMgDl, "glucoseMgDl")}`,
    ),
    check(
      "vital_signs_notes_check",
      sql`${t.notes} is null or length(${t.notes}) <= ${sql.raw(String(VITAL_NOTES_MAX_LENGTH))}`,
    ),
    check(
      "vital_signs_void_check",
      sql`(${t.voidedAt} is null and ${t.voidedBy} is null and ${t.voidReason} is null)
        or (${t.voidedAt} is not null and ${t.voidedBy} is not null and length(trim(${t.voidReason})) between 1 and ${sql.raw(String(CARE_SHORT_TEXT_MAX_LENGTH))})`,
    ),
    ...carePolicies("vital_signs", "vitals.read", "vitals.record"),
  ],
);

/** Reglas de alerta (A4 del roadmap, docs/decisions/0034). */
export const CARE_ALERT_RULES = [
  "weight_loss",
  "repeated_emergencies",
  "vital_out_of_range",
] as const;
export type CareAlertRule = (typeof CARE_ALERT_RULES)[number];

/**
 * Alertas por reglas, sin IA (A4 del roadmap): una baja de peso de 5 % o más
 * en 30 días, 3 emergencias o más en 30 días, o un control fuera de rango.
 * Las crea solo el worker (withSystemTenant), a partir de los eventos de
 * dominio; avisan a Master y Administración. Una por paciente, regla y
 * ventana (`window_key`, la fecha de la sede del hecho; la base no deja
 * repetirla). Quedan abiertas hasta que alguien las marca como revisadas:
 * no se borran. `detail` lleva solo números (valores, cantidades), nunca
 * textos.
 */
export const careAlerts = pgTable(
  "care_alerts",
  {
    id: primaryId(),
    organizationId: organizationId(),
    siteId: uuid("site_id").notNull(),
    residentId: uuid("resident_id").notNull(),
    rule: text("rule").$type<CareAlertRule>().notNull(),
    windowKey: text("window_key").notNull(),
    // Lo que la disparó: un control ("vital_sign") o una emergencia ("emergency").
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "restrict" }),
    resolutionNote: text("resolution_note"),
  },
  (t) => [
    unique("care_alerts_window_unique").on(t.organizationId, t.residentId, t.rule, t.windowKey),
    index("care_alerts_open_idx")
      .on(t.siteId, t.createdAt)
      .where(sql`${t.resolvedAt} is null`),
    index("care_alerts_resident_idx").on(t.residentId, t.rule, t.windowKey),
    foreignKey({
      name: "care_alerts_site_organization_fk",
      columns: [t.siteId, t.organizationId],
      foreignColumns: [sites.id, sites.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "care_alerts_resident_organization_fk",
      columns: [t.residentId, t.organizationId],
      foreignColumns: [residents.id, residents.organizationId],
    }).onDelete("restrict"),
    check(
      "care_alerts_rule_check",
      sql`${t.rule} in ('weight_loss', 'repeated_emergencies', 'vital_out_of_range')`,
    ),
    check("care_alerts_source_check", sql`${t.sourceType} in ('vital_sign', 'emergency')`),
    check("care_alerts_window_check", sql`${t.windowKey} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
    // Revisada = quién y cuándo, juntos; la nota es opcional y corta.
    check(
      "care_alerts_resolved_check",
      sql`(${t.resolvedAt} is null) = (${t.resolvedBy} is null)
        and (${t.resolutionNote} is null or (${t.resolvedAt} is not null and length(${t.resolutionNote}) <= ${sql.raw(String(CARE_SHORT_TEXT_MAX_LENGTH))}))`,
    ),
    // Las ven y las marcan como revisadas quienes las reciben (care.manage:
    // Master y Administración); las crea solo el sistema (sin persona).
    pgPolicy("care_alerts_select", {
      for: "select",
      to: appRole,
      using: sql`${inOrg} and ${systemOr("care.manage")}`,
    }),
    pgPolicy("care_alerts_insert", {
      for: "insert",
      to: appRole,
      withCheck: sql`${inOrg} and (select app.current_user_id()) is null`,
    }),
    pgPolicy("care_alerts_update", {
      for: "update",
      to: appRole,
      using: sql`${inOrg} and ${systemOr("care.manage")}`,
      withCheck: sql`${inOrg} and ${systemOr("care.manage")}`,
    }),
  ],
);

/**
 * Sin uso en la app desde 0039: todos los profesionales evolucionan a todos.
 * Equipo tratante (B1 del roadmap, docs/decisions/0035): qué Profesionales
 * de la residencia (cuentas con especialidad) atienden a cada paciente. Lo
 * arman Master y Administración desde la ficha (care.manage); lo ve quien
 * ve el cuidado (care.read). Un Profesional con pacientes asignados ve solo
 * esos en su ronda; sin asignaciones, a todos (como antes). No se borra: se
 * da de baja (`ended_at`) y queda el historial. La especialidad es la que
 * tenía la cuenta al asignarla.
 */
export const careTeam = pgTable(
  "care_team",
  {
    id: primaryId(),
    organizationId: organizationId(),
    siteId: uuid("site_id").notNull(),
    residentId: uuid("resident_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    specialtyId: uuid("specialty_id").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedBy: uuid("ended_by").references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    // Una sola asignación vigente por paciente y profesional.
    uniqueIndex("care_team_active_unique")
      .on(t.residentId, t.userId)
      .where(sql`${t.endedAt} is null`),
    index("care_team_user_active_idx")
      .on(t.userId, t.residentId)
      .where(sql`${t.endedAt} is null`),
    foreignKey({
      name: "care_team_site_organization_fk",
      columns: [t.siteId, t.organizationId],
      foreignColumns: [sites.id, sites.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "care_team_resident_organization_fk",
      columns: [t.residentId, t.organizationId],
      foreignColumns: [residents.id, residents.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "care_team_specialty_organization_fk",
      columns: [t.specialtyId, t.organizationId],
      foreignColumns: [specialties.id, specialties.organizationId],
    }).onDelete("restrict"),
    check("care_team_ended_check", sql`(${t.endedAt} is null) = (${t.endedBy} is null)`),
    ...carePolicies("care_team", "care.read", "care.manage"),
  ],
);
