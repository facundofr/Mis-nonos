# 0033 — Signos vitales y controles, con rangos de referencia

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Es B2 del roadmap (F2-VS-01, módulo M14 de 8.9).
  Sigue las reglas de las atenciones (0017, 0026) y los reintentos sin
  duplicados (0028). Los rangos de referencia **los tiene que validar la
  médica de la residencia** antes del uso real (19.4: comportamiento
  clínico).

## Decisiones

1. **Tabla `vital_signs`** (migraciones 0054 y 0055), una fila por toma:
   - peso (kg, un decimal), presión máxima y mínima (mmHg), frecuencia
     cardíaca (lpm), temperatura (°C, un decimal), saturación de oxígeno
     (%) y glucemia (mg/dL), más una observación corta («en ayunas», «con
     oxígeno»), la fecha y hora de la toma y quién la cargó;
   - **todas las medidas son opcionales, pero al menos una**, y la presión
     va completa (máxima y mínima, con la máxima mayor). Lo exige la base
     (`CHECK`) además del formulario;
   - **límites de carga** (`VITAL_LIMITS`, `db/schema/care.ts`): atajan
     errores de tipeo (una temperatura de 380). No son rangos clínicos;
   - el formulario acepta coma o punto («36,8»);
   - la toma no puede ser futura (5 minutos de margen, como las atenciones),
     y solo se carga a pacientes activos o internados fuera;
   - lleva el id del formulario (`client_request_id`): el mismo envío dos
     veces no duplica el control (0028).
2. **Sin edición: se anula con motivo**, como una atención. Anula quien lo
   cargó o quien gestiona el cuidado (`care.manage`: Master y
   Administración). Los anulados quedan en el historial, tachados, con
   quién, cuándo y por qué, y no cuentan para los gráficos, los últimos
   valores ni las alertas.
3. **Rangos de referencia en código** (`features/vitals/ranges.ts`),
   inclusive; fuera de ellos el control queda «fuera de rango»:

   | Medida              | Rango esperable | Por qué                                                                                                                        |
   | ------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
   | Presión máxima      | 90 a 140 mmHg   | Por debajo de 90, hipotensión; desde 140, hipertensión (guías habituales en adultos)                                           |
   | Presión mínima      | 60 a 90 mmHg    | Ídem: por debajo de 60 o por encima de 90                                                                                      |
   | Frecuencia cardíaca | 50 a 100 lpm    | El piso habitual es 60, pero muchos adultos mayores toman betabloqueantes y tienen 50 y pico: con 60 habría avisos todo el día |
   | Temperatura         | 35,5 a 37,5 °C  | Los adultos mayores levantan menos fiebre: 37,5 avisa antes que el 38 habitual; por debajo de 35,5, hipotermia                 |
   | Saturación          | 92 a 100 %      | Por debajo de 92 % se suele consultar; en EPOC el objetivo puede ser menor (ver «Riesgos»)                                     |
   | Glucemia            | 70 a 180 mg/dL  | Menos de 70 es hipoglucemia; 180 es el tope habitual sin saber si fue en ayunas                                                |
   | Peso                | —               | Depende de cada persona: lo que avisa es la baja de peso (0034)                                                                |

   No hay datos de pacientes en el código ni en las pruebas: los rangos son
   generales y se cambian en ese archivo y en esta tabla.

4. **Permisos nuevos** (matriz y migración 0055, juntos), del módulo del
   cuidado:
   - `vitals.read` («Ver los signos vitales y controles») y
     `vitals.record` («Registrar y anular controles de signos vitales»);
   - **los tienen los mismos roles que `care.read` y `care.record`:
     Master, Administración y Profesional.** Enfermería es Profesional
     desde 0040, y es quien toma los controles. Asistente no los tiene
     porque no carga nada (0021); si la residencia quiere que las
     asistentes tomen la presión, se le suma `vitals.record` (y
     `vitals.read`) con otra migración;
   - la base los exige en sus políticas RLS (como `care.read`): sin el
     permiso, las consultas no devuelven nada y el alta falla.
5. **Pantallas:**
   - pestaña **«Controles»** de la ficha (`vitals.read`): el último valor
     vigente de cada medida, marcado si está fuera de rango, y el
     formulario para cargar uno (`vitals.record`, con el paciente activo o
     internado). Al guardar dice qué quedó fuera de rango y que se avisa a
     la dirección;
   - **`/pacientes/<id>/controles`**: un gráfico por medida (la presión con
     las dos líneas) con la franja del rango esperable, y el historial con
     los anulados. El gráfico es un SVG propio (`features/vitals/chart.ts`
     y `components/vitals/vitals-chart.tsx`), sin dependencias nuevas ni
     JavaScript en el navegador; tiene título y descripción (cuántos
     controles, el último, el mínimo, el máximo y cuántos fuera de rango) y
     una tabla con los mismos datos. Fuera de rango no depende solo del
     color: el punto es más grande y la tabla lo dice.
6. **Auditoría:** `vitals.recorded` (con qué medidas se tomaron, nunca los
   valores) y `vitals.voided`, en la misma transacción. Aparecen en la
   pestaña Actividad del paciente.
7. **Alertas:** cada alta emite el evento `vitals.recorded` (solo
   identificadores) para que el worker revise las reglas (0034).

## Riesgos y límites

- **Se aparta de 8.9 (M14)**, que pide rangos y alertas «solo si los define
  el médico de la institución para ese residente». El roadmap R3 pidió
  rangos razonables en código; quedan como punto de partida, avisan sin
  diagnosticar ni recomendar nada, y **antes del uso real los tiene que
  aprobar la médica**. Lo que falta para cumplir 8.9 del todo son los
  rangos por paciente.
- Los rangos son los mismos para todos: no hay rangos por paciente (por
  ejemplo, saturación objetivo 88–92 % en EPOC). Si hace falta, se agregan
  por paciente en otra etapa.
- No hay controles programados (F2-VS-02): se cargan cuando se toman.
- Los gráficos usan los últimos 100 controles del paciente.
