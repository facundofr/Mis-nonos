# 0025 — Historial de fichaje y encabezado sin turno

- **Fecha:** 04/11/2026
- **Estado:** aceptada. Lo pidió el responsable del proyecto. Amplía 0020.

## Decisiones

1. **Historial de fichaje:** se arma con los registros que ya existen
   (`attendance_records`, solo se agregan). No hay tablas nuevas.
   - Una **estadía** es una entrada con su salida. La salida cierra la
     última entrada si pasaron menos de 36 h, así que una guardia de 24 h
     cuenta como una sola estadía, del día de la entrada.
   - Una entrada sin salida o una salida sin entrada quedan marcadas y no
     suman horas.
   - Una entrada de menos de 36 h sin salida es "Trabajando" y suma horas
     hasta ahora.
   - La lógica está en `features/attendance/history.ts`.
2. **Pantallas,** solo para Administración (`attendance.read`):
   - `/fichaje`: quién está ahora. Cada nombre lleva a su historial.
   - `/fichaje/historial`: calendario del mes con cuántas personas ficharon
     cada día. Tocando un día se ve quién entró y salió, y a qué hora. Sin
     día elegido, muestra las horas del mes de cada persona.
   - `/fichaje/personal/<id>`: calendario de una persona con las horas de
     cada día, el total del mes, cómo está ahora y cada entrada y salida.
   - Se busca por mes con las flechas o con el selector de mes.
3. **Encabezado:** ya no muestra el turno actual ("Turno Mañana · 06–14 h"),
   y el layout de la app ya no consulta la sede para eso.

## Actualización (09/12/2026): horas del mes en CSV

Es B3 del roadmap. En `/fichaje/historial`, «Descargar CSV» baja las horas
del mes elegido (`/api/fichaje/horas-csv?mes=AAAA-MM`):

1. **Una fila por persona y una columna por día**, más el total del mes,
   los días trabajados y las estadías sin cerrar. Es la misma cuenta que
   «Horas del mes por persona» (`summarizeByPerson`, en
   `features/attendance/history.ts`): una prueba de integración compara
   los totales de los dos. Una estadía cuenta en el día de la entrada.
2. **Para Excel en español:** separador `;`, BOM UTF-8, fechas
   `dd/mm/aaaa`, horas con coma decimal (`8,50`, redondeadas a minutos
   como el historial) y renglones CRLF. Un nombre que empieza con `=`,
   `+`, `-` o `@` va con un apóstrofo adelante, para que Excel no lo tome
   como una fórmula.
   - **Redondeo** (revisión de R3, 10/12/2026): el total del mes redondea
     los minutos exactos del mes, igual que el historial de la pantalla.
     Por eso puede diferir en algunas centésimas de la suma de los días,
     que se redondean cada uno. Se prefiere que el CSV coincida con la
     pantalla.
3. **Solo con `attendance.read`** (quien ya ve el historial). Cada descarga
   queda en la auditoría (`attendance.hours_exported`) con el mes y cuántas
   personas, sin nombres ni horas.
