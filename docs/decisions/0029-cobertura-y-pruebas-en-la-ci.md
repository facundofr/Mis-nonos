# 0029 — Cobertura, accesibilidad y pruebas de punta a punta en la CI

- **Fecha:** 08/12/2026
- **Estado:** aceptada. Sale de la auditoría integral del 08/12/2026 (E13,
  E14 y E17). Amplía 0001 (versiones) y 0007 (pruebas con Playwright).
- **Contexto:** las pruebas de punta a punta solo se corrían a mano, en
  `next dev`, y cuatro fallaban desde noviembre sin que nadie se enterara.
  Tampoco se medía la cobertura ni la accesibilidad.

## Decisiones

1. **Pruebas de punta a punta en la CI (E13):** un job `e2e` en
   `.github/workflows/ci.yml`, después de `checks`.
   - PostgreSQL 18 y Mailpit salen de `infra/compose/dev.yaml`: los service
     containers de GitHub no pueden montar `db/init` (los roles de 10.13).
   - La app, el worker (que crea los avisos de emergencia) y las
     migraciones corren desde la imagen de producción (`docker build` del
     `Dockerfile`), con el Chromium de Playwright. Al principio corrían con
     `next start`, pero dos bugs que solo tenía la imagen pasaron la CI y los
     encontró staging (#27: la redirección de los avisos a la dirección
     interna del contenedor; #28: `public/` fuera de la imagen). Playwright no
     levanta la app cuando recibe `E2E_EXTERNAL_SERVER`.
   - En producción la app no acepta SMTP sin cifrar (`lib/email/config.ts`).
     Por eso, en la CI Mailpit atiende STARTTLS con un certificado de prueba
     que genera el job (`tests/e2e/ci/mailpit-starttls.yaml`), y Node confía
     en él con `NODE_EXTRA_CA_CERTS`. No se tocó la app ni `infra/`.
   - Las variables de entorno son de prueba, inventadas; no hay secretos.
   - Si algo falla, el job sube el reporte y las trazas de Playwright
     (7 días). Solo tienen datos ficticios.
   - Localmente no cambia nada: `next dev` y el Edge instalado. Con
     `E2E_BASE_URL` se elige el puerto y con `E2E_CHANNEL`, el navegador.
     Playwright le pasa a `next dev` las variables del Mailpit de desarrollo,
     así que ya no hace falta `SMTP_HOST` en `.env.local`.
2. **Cobertura de las pruebas unitarias (E14):** el script
   `test:coverage` (Vitest con `@vitest/coverage-v8`).
   - Mide `lib/` y `features/`, incluidos los archivos que ninguna prueba
     unitaria importa. Las consultas a la base las cubren las pruebas de
     integración, y las pantallas, las e2e.
   - El 08/12/2026 dio líneas 38,74 %, sentencias 38,32 %, funciones
     42,42 % y ramas 35,40 %. El umbral (`vitest.config.mts`) queda apenas
     por debajo: 38, 38, 42 y 35. Es un piso para que no baje, no una meta;
     se sube cuando sube la cobertura.
   - La CI corre la cobertura en `checks` y publica el resumen en la página
     del job.
3. **Accesibilidad automatizada (E17):** `tests/e2e/accesibilidad.spec.ts`
   corre axe-core (`@axe-core/playwright`) en el ingreso, Inicio, la ficha
   de un paciente y Evoluciones.
   - Criterio: ninguna violación seria ni crítica.
   - Una regla solo se apaga por un problema conocido de la app, con un
     `TODO(frontend)` que dice qué arreglar. Se vuelve a prender cuando se
     corrige.
4. **Pruebas que se adaptaron a 0023, 0024 y 0028:**
   - `cuidado.spec.ts` vuelve a registrar una atención (desde la
     especialidad, porque Enfermería se quitó).
   - `usuarios.spec.ts` ya no usa las categorías de Novedades.
   - `turno.spec.ts` se saltea mientras Traspaso de turno esté oculto, y
     `secciones.spec.ts` prueba que responde 404 aun con sesión.

## Versiones

| Herramienta            | Versión | Nota                                                                       |
| ---------------------- | ------- | -------------------------------------------------------------------------- |
| `@vitest/coverage-v8`  | 5.0.5   | La misma que `vitest`: la exige como dependencia par. Publicada 15/10/2026 |
| `@axe-core/playwright` | 4.14.1  | Trae `axe-core` 4.14.1 (16/11/2026). Publicada el 24/11/2026               |

Las dos son herramientas de desarrollo (no llegan a producción) y tenían más
de una semana publicadas, como pide 0001. `@vitest/coverage-v8` tiene que
cambiar siempre junto con `vitest`. Renovate junta las herramientas de
desarrollo en un solo PR, así que suben juntas.

## Consecuencias

- La CI tarda más: el job `e2e` compila la app y corre toda la suite en
  serie (un solo worker de Playwright).
- Una prueba de punta a punta rota frena el PR, como las unitarias.
- Cuando se vuelva a mostrar Traspaso de turno, `turno.spec.ts` vuelve a
  correr sola (lee `lib/navigation/hidden.ts`).
