import { z } from "zod";

import { CARE_SHORT_TEXT_MAX_LENGTH } from "@/db/schema/care";

/** Marcar una alerta como revisada: una nota corta, opcional (qué se hizo). */
export const resolveAlertSchema = z.object({
  resolutionNote: z.preprocess(
    (value) => (typeof value === "string" ? value.trim() : ""),
    z
      .string()
      .max(CARE_SHORT_TEXT_MAX_LENGTH, `Como máximo ${CARE_SHORT_TEXT_MAX_LENGTH} caracteres.`)
      .transform((value) => (value === "" ? null : value)),
  ),
});
export type ResolveAlertInput = z.infer<typeof resolveAlertSchema>;
