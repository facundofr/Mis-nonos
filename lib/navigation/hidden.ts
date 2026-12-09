/*
 * Secciones que la residencia no usa por ahora (docs/decisions/0023 y 0028):
 * no aparecen en el menú ni en Inicio, y sus pantallas responden "no
 * encontrada" (el layout.tsx de cada una). Los datos no se borran. Para
 * volver a mostrar una, se la quita de acá.
 *
 * Especialidades volvió a mostrarse: desde las evoluciones (0026) cada
 * cuenta de Profesional lleva su especialidad y hace falta su catálogo.
 */
const HIDDEN_SECTIONS = new Set(["turno"]);

export function isSectionHidden(key: string): boolean {
  return HIDDEN_SECTIONS.has(key);
}
