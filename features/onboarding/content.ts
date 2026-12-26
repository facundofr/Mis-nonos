import type { PermissionKey } from "@/lib/auth/permissions";
import { isSectionHidden } from "@/lib/navigation/hidden";

/*
 * Textos de la guía de uso (onboarding). Cada paso y cada consejo aparece
 * solo si la persona tiene el permiso: la guía se arma según lo que cada
 * rol puede hacer. Sin datos de pacientes.
 */

export type WelcomeIcon =
  | "home"
  | "residents"
  | "evolutions"
  | "handover"
  | "admission"
  | "activity"
  | "settings"
  | "privacy"
  | "vitals"
  | "tasks"
  | "attendance";

export interface WelcomeStep {
  key: string;
  icon: WelcomeIcon;
  title: string;
  body: string;
  /** Hace falta alguno de estos permisos. Sin lista, lo ve cualquiera. */
  anyOf?: readonly PermissionKey[];
  /** No aparece si la persona tiene alguno de estos (otro paso ya lo cuenta). */
  noneOf?: readonly PermissionKey[];
}

export const WELCOME_KEY = "welcome";

export const WELCOME_STEPS: readonly WelcomeStep[] = [
  {
    key: "inicio",
    icon: "home",
    title: "Te damos la bienvenida",
    body: "Acá se registra el día a día de la residencia. En un minuto te mostramos lo principal.",
  },
  {
    key: "pacientes",
    icon: "residents",
    title: "Pacientes y emergencia",
    body: "En Pacientes buscás por nombre, habitación o DNI. El botón rojo «Emergencia» abre lo necesario para actuar: alergias, cobertura, a quién llamar y la hoja de derivación.",
    anyOf: ["emergency.view"],
  },
  {
    key: "evoluciones",
    icon: "evolutions",
    title: "Evoluciones",
    body: "En «Evoluciones» está la ronda de la semana: todos los pacientes que te falta evolucionar desde el lunes. Tocás uno, escribís la evolución y pasás al siguiente. El jueves te avisamos si te falta alguno. Administración ve cuántos lleva cada profesional.",
    anyOf: ["care.record"],
  },
  {
    key: "controles",
    icon: "vitals",
    title: "Controles y tareas",
    body: "En la ficha, «Controles» registra presión, pulso, temperatura, saturación, glucemia y peso, con su gráfico; si un valor sale de rango o el peso baja mucho, se avisa a Administración. En «Tareas» dejás lo que hay que hacer, para una persona o un rol, una vez o todos los días.",
    anyOf: ["vitals.record"],
  },
  {
    key: "tareas",
    icon: "tasks",
    title: "Tareas del turno",
    body: "En el Inicio ves las tareas que te tocan hoy o en tu turno. Tocá una para ir a la ficha y marcala hecha cuando la termines: queda tu nombre y la hora.",
    anyOf: ["tasks.complete"],
    noneOf: ["vitals.record"],
  },
  {
    key: "turno",
    icon: "handover",
    title: "Traspaso de turno",
    body: "Al terminar tu turno, en «Turno» lo entregás con una nota para quien entra.",
    anyOf: ["handover.deliver", "handover.confirm"],
  },
  {
    key: "fichaje",
    icon: "attendance",
    title: "Fichaje",
    body: "Al llegar y al irte, escaneá con la cámara del teléfono el QR de la entrada y tocá «Registrar entrada» o «Registrar salida»: queda la hora exacta.",
    anyOf: ["attendance.record"],
  },
  {
    key: "ingresos",
    icon: "admission",
    title: "Ingresos y legajo",
    body: "Las familias que piden una vacante quedan en «Solicitudes». Los pacientes entran con el ingreso guiado: datos, responsable, documentos y confirmación; se puede dejar a medias. Las fotos del legajo son privadas.",
    anyOf: ["admissions.manage"],
  },
  {
    key: "actividad",
    icon: "activity",
    title: "Avisos, actividad e indicadores",
    body: "La campana muestra tus avisos. En el Inicio ves las alertas de los controles, la actividad reciente y los legajos incompletos. En «Indicadores» están los números del mes; desde la ficha bajás el PDF de evoluciones del mes y, en el historial de fichaje, las horas en CSV para Excel.",
    anyOf: ["audit.read_all"],
  },
  {
    key: "configuracion",
    icon: "settings",
    title: "Dejá todo listo",
    body: "En Configuración cargás los datos de la residencia, el servicio de emergencias, los turnos, las categorías, las frases frecuentes de cada especialidad y cómo se ficha; en Usuarios y roles sumás al personal. En el Inicio tenés una lista con los pasos.",
    anyOf: ["settings.manage", "users.manage"],
  },
  {
    key: "privacidad",
    icon: "privacy",
    title: "Cuidamos los datos",
    body: "Todo lo que hacés queda registrado con tu usuario. No compartas tu contraseña y cerrá sesión en los teléfonos compartidos. Esta guía la podés volver a ver desde «Más».",
  },
];

export function welcomeStepsFor(permissions: ReadonlySet<PermissionKey>): WelcomeStep[] {
  return WELCOME_STEPS.filter(
    (step) =>
      !isSectionHidden(step.key) &&
      (!step.anyOf || step.anyOf.some((permission) => permissions.has(permission))) &&
      !step.noneOf?.some((permission) => permissions.has(permission)),
  );
}

/** Consejos que aparecen la primera vez que se entra a cada pantalla. */
export const TIPS = {
  pacientes: {
    title: "Buscá rápido",
    body: "Escribí nombre, habitación o DNI, con o sin acentos. «Emergencia» abre la ficha para actuar sin vueltas.",
  },
  ficha: {
    title: "Todo el paciente, por pestañas",
    body: "En «Evoluciones» leés lo que escribió cada profesional; en «Controles», los signos vitales y sus alertas; en «Tareas», lo que hay que hacer y quién lo hizo. En «Actividad» ves quién cambió qué y cuándo.",
  },
  controles: {
    title: "Un error se anula, no se edita",
    body: "Cada control queda con tu nombre y la hora. Si cargaste mal un valor, anulalo con el motivo y cargalo de nuevo: la alerta que había generado se cierra sola. Los puntos fuera de rango se marcan en el gráfico.",
  },
  indicadores: {
    title: "Salen de lo que se carga",
    body: "Cada número se calcula con lo registrado en la app en ese mes: si algo no cuadra, revisá que el personal cargue todo. Arriba elegís otro mes.",
  },
  evoluciones: {
    title: "Tu ronda de la semana",
    body: "Arriba, los pacientes que te faltan desde el lunes. Al guardar, «Siguiente» te lleva al próximo. Una evolución no se edita: si hay un error, se anula y se escribe de nuevo.",
  },
  turno: {
    title: "Entregá tu turno",
    body: "Una hora antes de terminar ya podés entregarlo con una nota para quien entra.",
  },
  ingresos: {
    title: "Ingresos a medias",
    body: "Un ingreso se puede dejar sin terminar y retomar desde acá. El paciente aparece en la lista recién cuando confirmás el ingreso.",
  },
  solicitudes: {
    title: "Antes del ingreso",
    body: "Cargá acá a las familias que piden una vacante. Cuando se confirma, «Convertir en ingreso» arma el ingreso guiado con los datos ya cargados.",
  },
  configuracion: {
    title: "Lo usa toda la residencia",
    body: "El servicio de emergencias que cargues aparece primero en cada ficha de emergencia, con su botón «Llamar».",
  },
  usuarios: {
    title: "Sumá al personal",
    body: "Quien no tiene email entra con un usuario y una contraseña provisoria que le das vos. A cada Profesional elegile su especialidad: así evoluciona a los pacientes. Desactivar a alguien le corta el acceso al instante.",
  },
  notificaciones: {
    title: "Tus avisos",
    body: "Los avisos no muestran datos de salud: tocá cada uno para ver el detalle, donde rigen los permisos.",
  },
} as const satisfies Record<string, { title: string; body: string }>;

export type TipKey = keyof typeof TIPS;

export const tipKey = (tip: TipKey) => `tip:${tip}`;

/** Claves de la lista "Puesta en marcha" que se marcan a mano. */
export const SETUP_CATALOGS_KEY = "setup:catalogos";
export const SETUP_HIDDEN_KEY = "setup:oculta";
