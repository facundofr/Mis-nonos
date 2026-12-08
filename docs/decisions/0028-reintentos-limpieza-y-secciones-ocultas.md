# 0028 — Reintentos sin duplicados, limpieza de eventos y secciones ocultas

- **Fecha:** 08/12/2026
- **Estado:** aceptada. Sale de la auditoría integral del 08/12/2026
  (B2, B6, D4 y F6). Amplía 0023 y 0026.

## Decisiones

1. **Reintentos sin duplicados (B2).** Evoluciones, atenciones y emergencias
   llevan el id del formulario (`client_request_id`, migración 0044):
   - lo genera el navegador al abrir el formulario (`RequestIdField`);
   - un índice único parcial por residencia impide guardar dos veces el
     mismo formulario. El segundo envío devuelve el registro que ya existe,
     sin otra auditoría;
   - las filas anteriores quedan en nulo, y un formulario sin id (abierto
     antes del cambio) se guarda como siempre.

   Es la base para guardar sin conexión, si algún día hace falta.

2. **Limpieza de `domain_events` (B6).** El worker borra todos los días a
   las 04:30 los eventos **procesados** hace más de 90 días, nunca los
   pendientes. Lo hace una función de la base que solo puede ejecutar el rol
   del worker (migración 0045), como en 0025; la función nunca borra menos
   de 30 días.
3. **Retención de la auditoría y de los avisos (D4):** `audit_events` y
   `notifications` no se purgan hasta tener el criterio legal. Las
   evoluciones son historia clínica (Ley 26.529).
4. **Secciones ocultas (F6):**
   - **Traspaso de turno** sigue oculto, y ahora sus pantallas responden «no
     encontrada» (`app/(app)/turno/layout.tsx`). Los datos quedan.
   - **Especialidades vuelve al menú:** desde 0026 cada cuenta de
     Profesional lleva su especialidad, y Administración necesita el
     catálogo para dar de alta una nueva.
