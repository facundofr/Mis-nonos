/*
 * Pestañas de la ficha del paciente (F.7). Las que llevan permiso aparecen
 * solo para quien lo tiene. Sin "use client": la página las filtra en el
 * servidor.
 */
export const TABS = [
  { key: "resumen", label: "Resumen" },
  // Evoluciones de los profesionales (docs/decisions/0026).
  { key: "evoluciones", label: "Evoluciones", permission: "care.read" },
  // Signos vitales y controles (docs/decisions/0033).
  { key: "controles", label: "Controles", permission: "vitals.read" },
  // Tareas con responsable (docs/decisions/0036).
  { key: "tareas", label: "Tareas", permission: "tasks.complete" },
  { key: "contactos", label: "Contactos" },
  { key: "legajo", label: "Legajo" },
  { key: "actividad", label: "Actividad", permission: "audit.read_resident" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];

/** Evoluciones que se muestran de entrada; "Ver más" trae hasta 200. */
export const EVOLUTIONS_PAGE = 20;
export const EVOLUTIONS_MAX = 200;
