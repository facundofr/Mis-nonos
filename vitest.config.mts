import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    // Cobertura de las pruebas unitarias (corepack pnpm test:coverage,
    // docs/decisions/0029). Mide la lógica compartida (lib/) y la de cada
    // módulo (features/), incluidos los archivos que ninguna prueba unitaria
    // importa, que cuentan como 0 %. Las consultas a la base las cubren las
    // pruebas de integración, y las pantallas, las e2e.
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts", "features/**/*.ts"],
      exclude: ["**/*.d.ts"],
      reporter: ["text-summary", "json-summary", "html"],
      // Apenas por debajo de lo medido el 08/12/2026 (líneas 38,74 %,
      // sentencias 38,32 %, funciones 42,42 %, ramas 35,40 %): no es una
      // meta, es un piso para que no baje. Se sube cuando suba la cobertura.
      thresholds: {
        lines: 38,
        statements: 38,
        functions: 42,
        branches: 35,
      },
    },
  },
});
