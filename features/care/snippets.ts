/*
 * Frases frecuentes de las evoluciones (D14 del roadmap). Puro y sin
 * dependencias: lo usa el formulario en el navegador y lo prueban las
 * unitarias.
 */

/**
 * Suma una frase al final del texto de la evolución, en un renglón aparte
 * (los espacios y saltos del final se descartan). Con el texto vacío, queda
 * solo la frase.
 */
export function appendSnippet(current: string, snippet: string): string {
  const trimmed = current.replace(/\s+$/, "");
  return trimmed ? `${trimmed}\n${snippet}` : snippet;
}
