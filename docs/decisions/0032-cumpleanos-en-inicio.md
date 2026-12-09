# 0032 — Cumpleaños de los pacientes en Inicio

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Es D15 del roadmap. Amplía 0012 (Inicio).

## Decisiones

1. **Tarjeta «Cumpleaños» en Inicio**, en la columna de cómo está la
   residencia, debajo de los indicadores:
   - lista a los pacientes **activos o internados fuera** de la sede que
     cumplen años **hoy o en los próximos 7 días**, del más cercano al más
     lejano: nombre, cuándo («Hoy», «Mañana» o el día de la semana con la
     fecha) y la edad que cumplen. Cada fila lleva a la ficha;
   - la ve todo el que puede ver pacientes (`residents.read`): no hay
     permiso nuevo ni tabla nueva;
   - **si no hay ninguno, no ocupa lugar**, tampoco mientras carga (el
     `Suspense` no tiene esqueleto).
2. **«Hoy» es la fecha de la sede** (`sites.timezone`), no la del servidor:
   a las 22:30 del 09/12 en Buenos Aires (01:30 del 10/12 en UTC) sigue
   siendo el cumpleaños del 09/12.
3. **29 de febrero:** en los años que no son bisiestos se festeja el **28 de
   febrero**, el último día del mes, como cuenta los plazos el Código Civil
   y Comercial (art. 6). La edad que se muestra es la que cumple ese día.
4. **Sin traer a todos los pacientes:** la consulta filtra en la base por
   día de nacimiento («MM-DD») de los 8 días del rango, más el 29/2 cuando
   el 28/2 de un año no bisiesto entra. El resto (edad, orden, cruce de año)
   lo calcula `features/residents/birthdays.ts`, que es puro y tiene pruebas
   unitarias.

## Fuera de esta etapa

- Avisos de cumpleaños (en la app o por email) y cumpleaños del personal.
