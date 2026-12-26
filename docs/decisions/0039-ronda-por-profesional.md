# 0039 — La ronda de evoluciones es de cada profesional

- **Fecha:** 26/12/2026
- **Estado:** aceptada. La pidió el responsable del proyecto. Cambia 0026 y
  0037 y reemplaza 0035.
- **Contexto:** hoy hay un profesional por especialidad, pero puede haber
  más. Cada uno tiene que evolucionar a todos los pacientes una vez por
  semana. Hasta ahora la semana se contaba por especialidad (si un
  kinesiólogo evolucionaba a un paciente, al otro también le figuraba
  hecho) y se podían asignar pacientes, lo que achicaba la ronda.

## Decisiones

1. **Cuenta por persona.** «Te faltan esta semana», el avance de Inicio y
   «Ya hiciste su evolución» miran solo las evoluciones que escribió esa
   persona. Una atención cargada a nombre de un profesional externo no
   cuenta como propia.
2. **Todos ven a todos.** La ronda lista a todos los pacientes de la
   residencia. La última evolución que muestra sigue siendo la de la
   especialidad, con su autor: sirve leer lo que dejó un colega.
3. **No se asignan pacientes.** Se quita el equipo tratante (0035) de la
   ficha y del código. La tabla `care_team` queda, sin uso, para no perder
   datos ni complicar la vuelta atrás.
4. **Avisos:** el jueves a las 10, a cada profesional al que le faltan
   evoluciones propias, en la app y por email. El lunes, el resumen de
   Administración nombra a cada profesional.
5. **Administración** ve una fila por profesional y, al tocarla, a quién le
   falta evolucionar. Una especialidad sin cuentas aparece solo si tuvo
   atenciones en la semana.
6. **Avisa, no obliga:** se puede escribir más de una evolución por semana
   y nada se bloquea si falta alguna.

## Riesgos y pendientes

- El recordatorio sale una vez por semana. Un segundo aviso (por ejemplo,
  el sábado) necesita otro tipo en `weekly_reminders`.
- Sin migraciones: la versión anterior funciona con la misma base.
