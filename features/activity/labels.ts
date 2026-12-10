import { PROFESSIONAL_KINDS } from "@/features/care/schemas";
import { COVERAGE_TYPES, DISCHARGE_REASONS, MODALITIES } from "@/features/residents/schemas";
import { STATUS_LABELS } from "@/features/residents/format";
import { SYSTEM_ROLES } from "@/lib/auth/policy";
import { formatDateKey } from "@/lib/time/format";

/*
 * Cómo se lee el historial: acciones y campos en palabras, y valores
 * legibles (Sí/No, fechas, estados). Solo para mostrar.
 */

export const ACTION_LABELS: Record<string, string> = {
  "attendance.in": "Registró su entrada",
  "attendance.out": "Registró su salida",
  "attendance.token_rotated": "Cambió el código QR de asistencia",
  "attendance.qr_mode_changed": "Cambió cómo se ficha (QR impreso o en pantalla)",
  "attendance.hours_exported": "Descargó las horas del mes (CSV)",
  "invitation.created": "Invitó a una persona",
  "invitation.accepted": "Aceptó la invitación",
  "invitation.revoked": "Anuló una invitación",
  "user.created": "Creó un usuario",
  "user.master_assigned": "Pasó a ser el usuario Master",
  "membership.updated": "Editó los datos de una persona",
  "membership.role_changed": "Cambió el rol de una persona",
  "membership.disabled": "Desactivó a una persona",
  "membership.reactivated": "Reactivó a una persona",
  "user.password_changed": "Cambió su contraseña",
  "user.password_reset": "Dio una contraseña provisoria",
  "profile.updated": "Editó su perfil",
  "organization.created": "Creó la residencia",
  "site.updated": "Editó los datos de la residencia",
  "shift.created": "Creó un turno",
  "shift.updated": "Editó un turno",
  "note_category.created": "Creó una categoría de novedades",
  "note_category.updated": "Editó una categoría de novedades",
  "document_type.created": "Creó un tipo de documento",
  "document_type.updated": "Editó un tipo de documento",
  "admission.started": "Empezó el ingreso",
  "admission.confirmed": "Confirmó el ingreso",
  "admission.cancelled": "Canceló el ingreso",
  "resident.updated": "Editó los datos",
  "resident.contact_added": "Agregó un contacto",
  "resident.contact_updated": "Editó un contacto",
  "resident.contact_removed": "Quitó un contacto",
  "resident.allergy_added": "Agregó una alergia",
  "resident.allergy_discarded": "Descartó una alergia",
  "resident.status_changed": "Cambió el estado",
  "resident.returned": "Registró la vuelta de la internación",
  "resident.document_uploaded": "Subió un documento al legajo",
  "resident.document_file_removed": "Quitó un archivo del legajo",
  "resident.document_viewed": "Abrió un documento del legajo",
  "emergency.viewed": "Abrió la ficha de emergencia",
  "emergency.pdf_generated": "Generó la hoja de derivación",
  "note.created": "Registró una novedad",
  "note.corrected": "Corrigió una novedad",
  "note.resolved": "Resolvió un seguimiento",
  "handover.delivered": "Entregó el turno",
  "admission_request.created": "Cargó la solicitud de ingreso",
  "admission_request.updated": "Editó la solicitud",
  "admission_request.status_changed": "Cambió el estado de la solicitud",
  "admission_request.discarded": "Descartó la solicitud",
  "admission_request.converted": "Convirtió la solicitud en ingreso",
  "admission_request.purged": "Borró solicitudes vencidas",
  "handover.confirmed": "Confirmó la recepción del turno",
  "site.public_intake_updated": "Cambió el formulario público",
  "care.specialty_created": "Agregó una especialidad",
  "care.specialty_updated": "Editó una especialidad",
  "care.professional_created": "Agregó un profesional",
  "care.professional_updated": "Editó un profesional",
  "care.snippet_created": "Agregó una frase frecuente",
  "care.snippet_updated": "Editó una frase frecuente",
  "care.snippet_reordered": "Cambió el orden de las frases frecuentes",
  "care.encounter_recorded": "Registró una atención",
  "care.encounter_voided": "Anuló una atención",
  "care.evolutions_pdf_generated": "Descargó el PDF de evoluciones del mes",
  "vitals.recorded": "Cargó un control de signos vitales",
  "vitals.voided": "Anuló un control de signos vitales",
  "care_alert.created": "Se generó una alerta del cuidado",
  "care_alert.resolved": "Marcó una alerta del cuidado como revisada",
  "care_team.assigned": "Sumó a un profesional al equipo tratante",
  "care_team.removed": "Quitó a un profesional del equipo tratante",
  "task.created": "Creó una tarea",
  "task.completed": "Marcó una tarea como hecha",
  "task.completion_undone": "Deshizo «hecha» en una tarea",
  "task.cancelled": "Canceló una tarea",
  "emergency.recorded": "Registró una emergencia",
  "emergency.closed": "Cerró una emergencia",
};

const FIELD_LABELS: Record<string, string> = {
  publicIntakeEnabled: "Formulario publicado",
  publicSlug: "Dirección pública",
  publicIntro: "Presentación",
  firstName: "Nombre",
  lastName: "Apellido",
  nationalId: "DNI",
  birthDate: "Nacimiento",
  birthPlace: "Lugar de nacimiento",
  previousAddress: "Domicilio anterior",
  roomLabel: "Habitación",
  admissionDate: "Fecha de ingreso",
  referralInstitution: "Institución que lo deriva",
  admissionModality: "Modalidad",
  coverageType: "Cobertura",
  coverageName: "Obra social o prepaga",
  coverageMemberNumber: "N.º de beneficiario o afiliado",
  coveragePlan: "Plan",
  nationalIdInCustody: "DNI en custodia",
  primaryPhysicianName: "Médico de cabecera",
  primaryPhysicianPhone: "Teléfono del médico",
  specialInstructions: "Indicaciones especiales",
  status: "Estado",
  hospitalizationPlace: "Internado en",
  hospitalizedSince: "Internado desde",
  dischargeDate: "Fecha de egreso",
  dischargeReason: "Motivo de egreso",
  dischargeNotes: "Observación del egreso",
  name: "Nombre",
  relationship: "Vínculo",
  address: "Domicilio",
  phonePrimary: "Teléfono",
  phoneMobile: "Celular",
  phoneWork: "Teléfono laboral",
  whatsapp: "WhatsApp",
  email: "Email",
  emergencyPriority: "Orden en emergencias",
  isAdmissionResponsible: "Responsable de la internación",
  isLegalRepresentative: "Referente legal",
  canReceiveInfo: "Recibe información",
  canPickUp: "Puede retirarlo/a",
  availabilityNotes: "Disponibilidad",
  lastVerifiedAt: "Verificado",
  substance: "Alergia",
  reaction: "Reacción",
  severity: "Gravedad",
  category: "Categoría",
  followUp: "Requiere seguimiento",
  amount: "Monto",
  billingDay: "Día de vencimiento",
  paidOn: "Fecha del pago",
  transferred: "Hubo traslado",
  kind: "Tipo",
  licenseNumber: "Matrícula",
  institution: "Institución",
  notes: "Notas",
  active: "Activo",
  roleKey: "Rol",
  profession: "Profesión",
  phone: "Teléfono",
  username: "Usuario",
  usualShiftId: "Turno habitual",
  specialtyId: "Especialidad",
  text: "Frase",
  attendanceQrMode: "QR de fichaje",
};

const VALUE_LABELS: Record<string, Record<string, string>> = {
  status: { ...STATUS_LABELS, discarded: "Descartada" },
  admissionModality: MODALITIES,
  coverageType: COVERAGE_TYPES,
  dischargeReason: DISCHARGE_REASONS,
  kind: PROFESSIONAL_KINDS,
  attendanceQrMode: { printed: "QR impreso", rotating: "QR en pantalla que cambia" },
  roleKey: {
    // Roles anteriores a docs/decisions/0021, para el historial viejo.
    direccion: "Dirección",
    enfermeria: "Enfermería",
    cuidado: "Cuidador/a",
    ...Object.fromEntries(SYSTEM_ROLES.map((role) => [role.key, role.name])),
  },
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function formatValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sí" : "No";
  const text = String(value);
  const mapped = VALUE_LABELS[field]?.[text];
  if (mapped) return mapped;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDateKey(text);
  return text;
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}
