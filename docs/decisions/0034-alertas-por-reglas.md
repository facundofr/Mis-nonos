# 0034 — Alertas por reglas, sin IA

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Es A4 del roadmap. Usa los controles de 0033, las
  emergencias (0017) y las notificaciones de la app (F1-NOT-01). Las
  reglas y sus umbrales **los tiene que validar la médica de la
  residencia** antes del uso real (19.4: comportamiento clínico).

## Decisiones

1. **Tres reglas fijas, en código** (`features/alerts/rules.ts`, puras y
   con pruebas):
   - **baja de peso**: el peso nuevo es 5 % o más menor que el **más alto**
     de los 30 días anteriores (solo tomas vigentes y anteriores a la
     nueva). Comparar con el más alto y no con el anterior evita que una
     baja lenta, de a un kilo, pase sin aviso;
   - **emergencias repetidas**: 3 o más emergencias del paciente en alguna
     ventana de 30 días que incluya a la nueva. Se miran también las
     ventanas que terminan después, por si la emergencia se cargó con fecha
     atrasada;
   - **control fuera de rango**: alguna medida fuera de los rangos de 0033.
   - **No se busca nada en el texto de las evoluciones** (ni palabras
     clave ni IA): solo números que ya están en la base.
2. **Disparadas por eventos de dominio, no por un trabajo diario.** Cargar
   un control ya emitía `vitals.recorded` (0033); registrar una emergencia
   ahora emite `emergency.recorded` (solo identificadores). La cola nueva
   `alerts.evaluate` recibe los dos y el worker evalúa las reglas con
   `withSystemTenant` de la residencia del evento. Por qué no un trabajo
   diario:
   - el aviso llega en segundos, no al día siguiente (una saturación de
     85 no puede esperar a la madrugada);
   - solo se mira al paciente que cambió, no a todos los de todas las
     residencias;
   - reintentos, cola de errores y relay ya existen (E15).
3. **Una alerta por paciente, regla y ventana.** La ventana es la fecha de
   la sede del hecho que la disparó (`window_key`), y la base no deja
   repetir la terna (`care_alerts_window_unique`). Además:
   - la baja de peso y las emergencias repetidas no se repiten si hay otra
     de la misma regla a menos de 30 días (para atrás o para adelante): se
     avisa una vez por ventana, no con cada kilo o cada emergencia más;
   - el control fuera de rango, una vez por día: si a la tarde vuelve a dar
     fiebre, ya hay una alerta de hoy;
   - dos trabajos a la vez para el mismo paciente y regla se esperan
     (`pg_advisory_xact_lock`), así que tampoco se duplica con reintentos
     en paralelo;
   - una alerta revisada **sigue contando** para la ventana: revisarla no
     hace que vuelva a avisar el mismo día (o mes).
4. **Avisos en la app a Master y Administración** (`createNotifications`,
   una por persona y alerta, con clave única). El aviso dice «Nueva alerta
   del cuidado» y el nombre del paciente, **sin datos de salud** (ni la
   regla ni los valores): lleva a la pantalla de controles, donde rigen los
   permisos.
5. **Tabla `care_alerts`** (migraciones 0056 y 0057):
   - `detail` guarda solo números (los valores fuera de rango, el peso de
     antes y de ahora, cuántas emergencias), nunca texto;
   - **las crea solo el sistema**: la política de alta exige que no haya
     persona (`app.current_user_id()` nulo), así que desde la app no se
     pueden inventar;
   - **no se borran**: se marcan como revisadas (quién, cuándo y una nota
     opcional de qué se hizo). GRANT sin DELETE y con UPDATE solo de esas
     tres columnas;
   - las ven y las revisan quienes las reciben: **sin permiso nuevo**, se
     usa `care.manage` (Master y Administración), el mismo que ya decide
     sobre el cuidado. Profesional y Asistente no las ven.
6. **Dónde se ven:**
   - en **«Tareas del turno»** de Inicio, para quien tiene `care.manage`:
     las abiertas de la sede, de la más vieja a la más nueva (hasta 5; del
     resto se dice cuántas, con una consulta de conteo);
   - en **Controles** del paciente (`/pacientes/[id]/controles#alertas`):
     las abiertas primero, con «Marcar como revisada», y las revisadas
     debajo con quién y qué se hizo;
   - en la actividad de la ficha, como «Se generó una alerta del cuidado»
     (el sistema) y «Marcó una alerta del cuidado como revisada».
7. **Auditoría:** `care_alert.created` (sin persona: la crea el sistema) y
   `care_alert.resolved`, con el paciente y la regla, nunca los valores.

## Riesgos y pendientes

- **Límite de 8.9 y 19.4:** las alertas avisan que algo merece una mirada
  («revisá»), no diagnostican ni recomiendan qué hacer, y no cambian nada
  solas (no son «decisiones automáticas sobre cuidados»). Igual, 8.9 pide
  que los rangos los defina la médica para cada residente: hasta que eso
  exista, las reglas y rangos generales **los tiene que aprobar la médica
  antes del uso real** (ver 0033).
- **Anular un control cierra la alerta que disparó** (revisión de R3,
  10/12/2026), sin borrarla.
  - **Cómo:** el evento `vitals.voided` llega al worker, que marca la
    alerta como revisada por quien anuló el control, con la nota «Se anuló
    el control que la generó.», y lo deja en el registro de cambios. Así se
    sigue viendo que hubo un aviso.
  - **Silencio:** una alerta de un control anulado tampoco silencia las que
    vienen después. Si no, un error de carga (50 kg en vez de 70)
    escondería una baja de peso real durante 30 días.
  - **Límite:** si el control anulado y uno real fuera de rango son del
    mismo día, la alerta del real no se crea, porque la clave única es por
    día. La del error queda cerrada.
- Un control cargado con fecha atrasada se compara con lo que había antes
  de esa fecha; si después se carga uno más viejo, no se recalcula.
- Los umbrales (5 %, 3 emergencias, 30 días) y los rangos son generales;
  si la médica pide otros por paciente (por ejemplo, saturación en EPOC),
  hace falta un rango por paciente, que hoy no existe.
- Si el worker está caído, las alertas llegan cuando vuelve (el evento
  queda en la tabla de eventos hasta que el relay lo pasa).
