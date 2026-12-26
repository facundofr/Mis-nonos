# 0035 — Equipo tratante por paciente

- **Fecha:** 09/12/2026
- **Estado:** reemplazada por 0039 (26/12/2026): ya no se asignan pacientes.
  Antes: aceptada. Es B1 del roadmap y resuelve C10 (la ronda de cada
  Profesional mostraba a todos los pacientes). Completa F2-CT-01 en la
  parte del equipo por paciente; el catálogo de profesionales externos
  (0017) queda como está.

## Decisiones

1. **Tabla `care_team`** (migraciones 0058 y 0059): paciente ↔ cuenta
   interna de un Profesional, con la especialidad que tenía la cuenta al
   asignarlo (0026: las cuentas de los profesionales llevan su
   especialidad).
   - Solo entran **Profesionales activos de la residencia con una
     especialidad activa**. Los profesionales externos del catálogo no
     tienen cuenta, no hacen ronda y no entran.
   - Una asignación vigente por paciente y profesional (índice único
     parcial); sumar dos veces no duplica ni vuelve a auditar.
   - **No se borra: se da de baja** (`ended_at`, `ended_by`). GRANT sin
     DELETE y con UPDATE solo de esas dos columnas; se puede volver a
     sumar.
   - Solo a pacientes activos o internados fuera.
2. **Sin permiso nuevo.** Lo arman Master y Administración con
   `care.manage` (quienes ya deciden sobre el cuidado: especialidades,
   anular atenciones de otros) y lo ve quien ve el cuidado (`care.read`:
   Master, Administración y Profesional). Las políticas RLS lo exigen
   también en la base. Asistente no lo ve, como el resto del cuidado.
3. **La ronda del Profesional:** si tiene pacientes asignados que están en
   la residencia o internados fuera, su ronda muestra **solo esos**; si
   no tiene ninguno, **a todos, como hasta ahora**. Una asignación a un
   paciente que ya se fue no cuenta (si no, vería una ronda vacía).
   - La misma condición (`inMyRound`, `features/care-team/queries.ts`) la
     usan la ronda (`weeklyRound`), el conteo de Inicio
     (`countRoundProgress`) y el recordatorio de los jueves
     (`pendingRoundReminders`), así los tres dicen lo mismo.
   - Administración mirando la ronda de una especialidad y el resumen
     semanal siguen contando a todos.
   - **No cambian** la visibilidad de la ficha ni otras pantallas: un
     Profesional puede abrir la ficha de cualquier paciente y evolucionarlo
     desde ahí, como hoy.
4. **Pantalla:** sección «Equipo tratante» arriba de la pestaña
   Evoluciones de la ficha: quiénes lo atienden (nombre y especialidad),
   «Quitar» y «Sumar al equipo» para Master y Administración. La ronda del
   Profesional dice cuando ve solo a sus pacientes asignados.
5. **Auditoría:** `care_team.assigned` y `care_team.removed`, con el
   paciente y la persona; aparecen en la actividad de la ficha.

## Riesgos y pendientes

- Si a un Profesional le cambian la especialidad, sus asignaciones quedan
  con la anterior (se ve en la ficha); su ronda sigue filtrando por
  paciente, no por especialidad.
- Con pacientes asignados, el Profesional no ve en su ronda a los demás
  aunque los evolucione desde la ficha: si lo hace seguido, conviene
  sumarlo al equipo de esos pacientes.
