# 0037 — PDF del mes, recordatorios de la ronda, frases frecuentes y app instalable

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Registra cuatro mejoras rápidas del roadmap que se
  hicieron sin decisión propia:
  - D12 y D13, que extienden 0026;
  - D14;
  - D10, desplegada con R2.

## Decisiones

1. **PDF del mes con las evoluciones de un paciente (D12).**
   - **Ruta:** `/api/pacientes/[id]/evoluciones-pdf?mes=AAAA-MM`, con
     `@react-pdf`, igual que la hoja de derivación.
   - **Meses:** se elige el mes en curso de la sede o uno de los
     anteriores; no hay meses futuros.
   - **Permiso nuevo `care.export`,** solo para Master y Administración. Es
     para las auditorías de la obra social y de la residencia, no para el
     día a día.
   - **Dónde aparece:** la descarga está en la pestaña Evoluciones de la
     ficha, y solo con ese permiso.
   - **Control:** la ruta vuelve a verificar el permiso, y cada descarga
     queda en el registro de cambios.
   - **Contenido:** el PDF trae las evoluciones vigentes del mes, sin las
     anuladas.
2. **Recordatorios de la ronda (D13).** Son dos trabajos programados del
   worker, en la hora de la residencia:
   - **jueves a las 10:** aviso en la app y por email a cada profesional
     que todavía tiene pacientes sin evolucionar esa semana;
   - **lunes a las 9:** resumen de la semana anterior a Administración.

   Los emails no llevan nombres ni datos de pacientes: dicen cuántos faltan
   y llevan el enlace a la app. La tabla `weekly_reminders` guarda una fila
   por persona, tipo y semana, con clave única. Así, un reintento o una
   segunda corrida en la misma semana no repite el aviso ni el email. Hay
   una excepción: si la base se cae justo después de que el email salió y
   antes de anotarlo, el reintento lo vuelve a mandar. La entrega es «al
   menos una vez», y es aceptable para un recordatorio.
   Desde 0039, el jueves cuenta a todos los pacientes que esa persona no
   evolucionó, y el lunes resume por profesional.

3. **Frases frecuentes por especialidad (D14).**
   - **Qué son:** botones sobre el texto de la evolución que suman una
     frase con un toque.
   - **Quién las arma:** quien gestiona el cuidado (`care.manage`), en
     Configuración. Las ven quienes evolucionan en esa especialidad
     (`care.read`).
   - **Sin borrar:** se desactivan, como el resto de los catálogos (tabla
     `evolution_snippets`, RLS por residencia y sin `DELETE`).
   - **Por qué así:** son ayudas para escribir, no texto clínico
     automático. La evolución la sigue firmando quien la escribe.
4. **App instalable (D10).** Con `app/manifest.ts`, el teléfono ofrece
   «Agregar a la pantalla de inicio», que abre en `/inicio` sin la barra
   del navegador.
   - **Íconos:** de 192 y 512 px, más uno _maskable_, en `public/icons/`.
   - **Acceso sin sesión:** `proxy.ts` deja pedir `/manifest.webmanifest`
     sin sesión, porque el navegador lo pide sin cookies.
   - **Fuera de alcance:** notificaciones push, trabajo sin conexión y
     publicación en las tiendas. Son el plan móvil, aparte.
   - **Calidad de los íconos:** salen del logo de 256 px, así que se ven
     aceptables pero no nítidos. Hace falta el logo en alta resolución.

## Consecuencias

- `care.export` se suma a la matriz en `lib/auth/permissions.ts` y en la
  migración 0048. La prueba unitaria compara los dos.
- Si una residencia no quiere los emails de los jueves, por ahora se apaga
  el trabajo programado. Una preferencia por persona queda para cuando
  alguien la pida.
