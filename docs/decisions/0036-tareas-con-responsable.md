# 0036 — Tareas con responsable

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Es B4 del roadmap (F2-TAR-01). **Revisa 0021 en
  un punto:** Asistente puede marcar tareas como hechas.

## Decisiones

1. **Tablas** (migraciones 0060 y 0061):
   - `tasks`: de un paciente, con qué hay que hacer (hasta 120 caracteres),
     indicaciones opcionales, **repetición** (una vez, todos los días o una
     vez por semana), la fecha (la única vez, o desde cuándo; si es
     semanal, el día de la semana de esa fecha), **turno opcional** y
     **responsable: una persona o un rol** (uno de los dos; lo exige la
     base). Lleva el id del formulario: el mismo envío dos veces no la
     duplica (0028);
   - `task_completions`: cada vez que se hizo, con la fecha de la tarea,
     quién y cuándo. **Una por tarea y fecha** (única en la base): dos
     personas no la marcan dos veces;
   - **nada se borra:** una tarea se cancela con motivo (la cancela quien la
     creó o quien gestiona el cuidado, `care.manage`), y lo hecho solo se
     agrega. GRANT sin DELETE; en `tasks`, UPDATE solo de las columnas de
     la cancelación; en `task_completions`, sin UPDATE.
2. **Qué día toca** (`features/tasks/recurrence.ts`, puro y con pruebas):
   - una vez: solo ese día; diaria: desde la fecha; semanal: el mismo día
     de la semana, desde la fecha;
   - **sin turno**, es de todo el día y cuenta a la fecha de hoy en la sede;
   - **con turno**, aparece y se marca solo durante ese turno, y cuenta a la
     fecha en que empezó el turno (la del turno noche que arrancó ayer a
     las 22 es la de ayer: así no se marca dos veces en la misma noche);
   - la misma regla está en SQL para «Tareas del turno»
     (`features/tasks/queries.ts`), y las pruebas comparan la lista con su
     conteo.
3. **Permisos nuevos** (matriz y migración 0061, juntos), del módulo del
   cuidado:
   - `tasks.manage` («Crear y cancelar tareas de los pacientes»): Master,
     Administración y Profesional, los mismos que `care.record`;
   - `tasks.complete` («Ver las tareas de los pacientes y marcarlas
     hechas»): **todos los roles, también Asistente.** Una tarea puede ser
     «del rol Asistente» (cambiar de posición, acompañar al baño), y quien
     la hace tiene que poder marcarla. Es lo único que Asistente carga; el
     resto de 0021 sigue igual. Si la residencia no lo quiere, se le saca
     el permiso con otra migración y las tareas se asignan a otros roles;
   - cualquiera con `tasks.complete` puede marcar una tarea, no solo el
     responsable: si una compañera la cubre, queda su nombre;
   - la base exige los dos permisos en sus políticas RLS.
4. **Dónde se ven:**
   - **«Tareas del turno» de Inicio**, para el responsable (la persona, o
     cualquiera con ese rol): las que tocan hoy o en el turno en curso y
     todavía nadie hizo, de pacientes en la residencia. Hasta 5 listadas;
     del resto se dice cuántas (con una consulta de conteo). Llevan a la
     ficha;
   - **pestaña «Tareas» de la ficha** (`tasks.complete`): las vigentes, cuándo
     tocan, quién la hace, «Marcar hecha» (o quién y a qué hora la hizo),
     cancelar, y el formulario para crear una (`tasks.manage`, con el
     paciente activo o internado fuera);
   - en la pantalla de evolución, un enlace para crear una tarea en la
     ficha (el formulario completo vive ahí).
5. **Auditoría:** `task.created` (repetición, si es de una persona o un
   rol, si tiene turno), `task.completed` (la fecha) y `task.cancelled`,
   siempre con el paciente y **nunca el texto de la tarea** (puede tener
   datos de salud).

## Riesgos y pendientes

- Sin vencimiento ni avisos: una tarea no hecha no avisa a nadie; deja de
  aparecer cuando termina el día o el turno.
- ~~No se puede deshacer «Marcar hecha».~~ Desde R4 se deshace: quien la
  marcó o `care.manage`, solo la de ahora (0038).
- En la pantalla de evolución ya no es un enlace: el formulario se
  despliega ahí mismo (0038).
- Sin turnos configurados en la sede, solo hay tareas de todo el día.
- Una tarea de un paciente internado fuera no aparece en «Tareas del turno»
  (no está en la residencia), pero sí en su ficha.
