import { describe, expect, it } from "vitest";

import { encounterSchema, evolutionSchema } from "@/features/care/schemas";

const valid = {
  notes: "Camina con andador; se trabajó equilibrio.",
  instructions: "",
  nextControlOn: "",
  occurredDate: "2026-12-07",
  occurredTime: "10:30",
};

describe("Evolución de un profesional (0026)", () => {
  it("la evolución es obligatoria; indicaciones y próximo control, no", () => {
    expect(evolutionSchema.parse(valid)).toEqual({
      ...valid,
      instructions: null,
      nextControlOn: null,
    });
    const empty = evolutionSchema.safeParse({ ...valid, notes: "   " });
    expect(empty.success).toBe(false);
    expect(empty.error?.issues[0]?.path).toEqual(["notes"]);
    expect(evolutionSchema.safeParse({ ...valid, notes: undefined }).success).toBe(false);
  });

  it("admite hasta 4000 caracteres (una evolución de psicología puede ser larga)", () => {
    expect(evolutionSchema.safeParse({ ...valid, notes: "a".repeat(4000) }).success).toBe(true);
    expect(evolutionSchema.safeParse({ ...valid, notes: "a".repeat(4001) }).success).toBe(false);
    expect(
      encounterSchema.safeParse({
        specialtyId: "7f1c2a9e-3b4d-4e5f-8a6b-1c2d3e4f5a6b",
        professionalId: "",
        occurredDate: "2026-12-07",
        occurredTime: "10:30",
        location: "in_house",
        reason: "Control",
        notes: "a".repeat(4000),
        instructions: "",
        nextControlOn: "",
      }).success,
    ).toBe(true);
  });

  it("pide fecha y hora válidas", () => {
    expect(evolutionSchema.safeParse({ ...valid, occurredDate: "07/12/2026" }).success).toBe(false);
    expect(evolutionSchema.safeParse({ ...valid, occurredTime: "25:00" }).success).toBe(false);
    expect(evolutionSchema.safeParse({ ...valid, nextControlOn: "mañana" }).success).toBe(false);
  });
});
