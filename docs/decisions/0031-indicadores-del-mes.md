# 0031 — Indicadores del mes para la dirección

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Es B5 del roadmap. Adelanta una parte del «panel de
  dirección con indicadores consolidados» de la fase 7 (7.8), para una
  sola sede.

## Decisiones

1. **Pantalla `/indicadores`**, por mes (selector de mes y flechas, como el
   historial de fichaje; por defecto el mes en curso, sin meses futuros):
   - **evoluciones por especialidad:** las atenciones y evoluciones
     vigentes del mes (sin las anuladas) y a cuántos pacientes distintos.
     Cuentan todas las atenciones, como la ronda de la semana (0026): una
     evolución es una atención. Aparecen las especialidades activas, aunque
     estén en cero, y las desactivadas que tuvieron alguna;
   - **emergencias** registradas en el mes y cuántas tuvieron traslado;
   - **ingresos** (pacientes con fecha de ingreso en el mes, sin los
     borradores ni los ingresos cancelados) y **egresos** con fecha en el
     mes, por motivo;
   - **horas del personal:** la misma cuenta que el historial de fichaje
     (0025): horas, personas que ficharon, estadías completas o en curso y
     estadías sin cerrar, con un enlace al historial del mes.
2. **Solo números agregados.** La pantalla no muestra nombres ni textos de
   pacientes; los nombres de las especialidades son del catálogo.
3. **Permiso nuevo `reports.read`** («Ver los indicadores del mes»), del
   núcleo, solo para Master y Administración: en `lib/auth/permissions.ts`
   y en la migración 0053, juntos.
   - Cada número sale de una consulta con `withTenant`: la base sigue
     exigiendo el permiso de cada tabla (`care.read`,
     `emergencies.manage`, `attendance.read`). Si falta (por ejemplo, con
     el módulo del cuidado apagado), esa sección no se muestra.
   - Ver los indicadores no se audita: no cambia nada ni muestra datos
     personales.
4. **En el menú:** entrada «Indicadores» en «Más» (bloque Administración).
   Por ahora se agrega desde `app/(app)/mas/page.tsx` y no desde
   `components/layout/nav-items.ts`, que estaba en cambio en otra rama:
   para que aparezca también en el menú lateral de escritorio, hay que
   mover esa entrada a `NAV_ITEMS`.
5. La lógica está en `features/reports/indicators.ts`; una prueba de
   integración compara cada número con conteos directos sobre las tablas
   para un set de datos armado en la prueba, y que otra residencia no los
   ve.

## Fuera de esta etapa

- Comparar con el mes anterior o mostrar la evolución de varios meses.
- Ocupación (camas y pacientes al cierre del mes): hoy no hay historial de
  estados por fecha.
- Varias sedes juntas (F7-ESC-01).
