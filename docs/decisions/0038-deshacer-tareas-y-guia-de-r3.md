# 0038 — Deshacer «hecha», tareas desde la evolución y guía de R3

- **Fecha:** 10/12/2026
- **Estado:** aceptada. R4: cierra límites que dejaron 0036 y la entrega de
  R3, antes de que la residencia empiece a usar la app (en producción
  todavía no hay profesionales ni pacientes activos).

## Contexto

- 0036 dejó «Marcar hecha» sin vuelta atrás: un toque por error quedaba como
  hecho y la tarea desaparecía de «Tareas del turno» aunque nadie la
  hubiera hecho. Es justo el error que más cuesta ver.
- Las tareas se creaban solo en la ficha. Desde la pantalla de evolución
  había un enlace, y quien estaba escribiendo tenía que salir de ahí.
- La guía de uso (bienvenida, consejos y «Puesta en marcha») no contaba
  nada de R3. Asistente, que solo marca tareas y ficha, veía una
  bienvenida sin ninguna de esas dos cosas.

## Decisiones

1. **Deshacer «hecha»** (migraciones 0062 y 0063):
   - `task_completions` suma `undone_at` y `undone_by`, que van juntos (lo
     exige la base). La marca deshecha no cuenta: la tarea vuelve a
     «Tareas del turno» y a «Marcar hecha»;
   - **la clave única de 0060 no cambia.** Volver a marcar una deshecha
     actualiza la misma fila (`ON CONFLICT … DO UPDATE` solo si estaba
     deshecha), a nombre de quien la hizo ahora. Así la versión anterior
     de la app sigue marcando tareas con la base nueva (la vuelta atrás no
     se rompe); solo mostraría como hecha una deshecha;
   - **quién:** quien la marcó, o quien gestiona el cuidado
     (`care.manage`), igual que cancelar una tarea. **Cuándo:** solo la de
     ahora (hoy o el turno en curso), la única que se ve; lo de otros días
     queda como está. El botón manda la marca que se ve en pantalla: si
     mientras tanto cambió el día o alguien la volvió a marcar, no se
     deshace otra, avisa que hay que volver a abrir;
   - la base lo exige también: la política de UPDATE solo muestra la fila
     a quien la marcó, a `care.manage` o, si está deshecha, a quien la
     vuelve a marcar; y no deja ponerla a nombre de otra persona. Un
     trigger (el primero del proyecto: una política no compara el antes y
     el después) solo admite pasar de hecha a deshecha, sin tocar quién ni
     cuándo, y de deshecha a hecha. GRANT de
     UPDATE solo de las columnas de la marca; sigue sin DELETE;
   - **historial:** la fila guarda la última marca; la secuencia completa
     queda en la auditoría (`task.completed` y `task.completion_undone`,
     esta con `markedBySamePerson`), sin el texto de la tarea.
2. **Tareas desde la evolución:** el formulario completo se despliega en la
   pantalla de evolución. Ahí no se va de la página al crear (no se pierde
   la evolución a medio escribir): avisa «Tarea creada» y queda vacío, con
   otro id de reintento (0028), para crear otra. Desde la ficha sigue igual.
3. **Guía de uso:**
   - bienvenida: «Controles y tareas» para quien registra controles;
     «Tareas del turno» para quien solo las marca (Asistente; `noneOf`
     evita contarlo dos veces); «Fichaje» para todos; Indicadores, PDF y
     CSV en el paso de Administración. Una prueba unitaria fija qué pasos
     ve cada rol;
   - consejos de la primera vez en Controles e Indicadores, y el de la
     ficha nombra las pestañas nuevas;
   - «Puesta en marcha» suma «Profesionales con su especialidad»: sin
     alguno no hay ronda de evoluciones ni recordatorio de los jueves.
4. **e2e contra staging en un comando** (`staging.sh e2e <repo>`): carga el
   entorno y el secreto de firma sin mostrarlos, prende el 2FA que las e2e
   exigen y lo deja como estaba al terminar.

## Riesgos y pendientes

- Sigue sin vencimiento ni avisos de tareas no hechas: con la residencia
  sin usar la app todavía, conviene ver primero cómo la usan.
- Si se vuelve a R3, una tarea deshecha se vería como hecha hasta que se
  vuelva a desplegar R4.
