# 0026 — Evoluciones semanales de los profesionales

- **Fecha:** 07/12/2026
- **Estado:** aceptada. Desde 0039, la ronda, los avisos y el resumen
  cuentan por profesional, no por especialidad. Lo pidió el responsable del proyecto. Amplía 0017
  y 0021.
- **Contexto:** en la residencia trabajan kinesiólogo, médica, psicóloga,
  acompañante terapéutico y otros profesionales. Cada uno pasa una vez
  por semana, ve a cada paciente y deja una **evolución** escrita. Cada
  uno tiene su propia cuenta y evoluciona desde el teléfono durante la
  visita.

## Decisiones

1. **Una evolución es una atención** (`care_encounters`, 0017). Se
   registra en la residencia, con la especialidad de la cuenta de quien
   la escribe, sin profesional elegido (atendió quien registra) y con el
   motivo fijo "Evolución". Así se reutilizan tal cual:
   - las reglas de la atención: no se edita, se anula con motivo;
   - las políticas RLS con permiso (`care.read` y `care.record`);
   - la auditoría, que no copia el texto clínico;
   - el próximo control, que ya alimenta la agenda de Inicio.
2. **La cuenta del Profesional lleva su especialidad**
   (`organization_memberships.specialty_id`, migración 0043):
   - es obligatoria para el rol Profesional y se elige del catálogo de
     especialidades. La profesión sigue siendo texto libre (0021);
   - con otro rol no se guarda;
   - la invitación también la lleva (`invitations.specialty_id`) y pasa a
     la membresía al aceptarla; `app.find_invitation` la devuelve;
   - una especialidad desactivada no se puede elegir. Si la persona ya la
     tenía, la conserva al editar, pero no puede guardar evoluciones
     hasta que Administración la cambie.
   - **Cambio respecto del plan:** se pensó vincular la cuenta con un
     `professionals` (`professionals.user_id`). Se guardó la especialidad
     en la membresía porque es más simple: no duplica el nombre, y el
     catálogo de profesionales queda para los externos, sin usuario
     (5.10).
3. **Una especialidad por cuenta.** Si alguien trabaja en dos, por ahora
   necesita dos cuentas o se amplía más adelante.
4. **La ronda de la semana** (`/evoluciones`, en el menú del día a día y
   como pestaña del teléfono, con `care.record`):
   - la semana va de lunes 00:00 a domingo 23:59, en la hora de la sede
     (`startOfLocalWeek`, `lib/time/zoned.ts`);
   - lista a todos los pacientes activos, agrupados en "Te faltan esta
     semana" y "Ya evolucionados"; están ordenados por número de
     habitación, como se recorre la casa;
   - los internados fuera aparecen aparte y no cuentan;
   - cuenta la última atención vigente (sin anular) de la especialidad,
     la haya escrito quien sea;
   - al guardar vuelve a la ronda con "Siguiente: <paciente>";
   - el borrador queda en la pestaña del navegador (`sessionStorage`) por
     si se corta la conexión. No se usa `localStorage` para que el texto
     clínico no quede en un equipo compartido.
5. **Evolucionar** (`/evoluciones/<paciente>`): muestra las alergias y la
   última evolución de la especialidad, para leerla antes de escribir.
   - El texto es obligatorio; las indicaciones y el próximo control, no.
   - La fecha y la hora son las de cuando se abrió la pantalla, y se
     pueden cambiar. No pueden ser futuras.
   - Las observaciones e indicaciones de una atención suben de 2000 a 4000
     caracteres, porque una evolución de psicología puede ser larga.
6. **Quién anula:** quien registró la atención, o quien tiene
   `care.manage` (Administración y Master). Un Profesional ya no puede
   anular la atención de otro. Lo verifica el servicio (`voidEncounter`)
   con `app.current_user_can('care.manage')`. El formulario de anulación
   solo aparece para quien puede anular.
7. **Ficha del paciente:** pestaña "Evoluciones" (`care.read`). Muestra
   todas las especialidades con el texto completo, el autor y su
   profesión, y las anuladas tachadas con el motivo.
   - Se filtra por especialidad y tiene "Ver más" (20 de entrada y hasta
     200).
   - Tiene el botón "Evolucionar" para quien tiene especialidad.
   - Los profesionales leen las evoluciones de todas las especialidades:
     es trabajo interdisciplinario. La Asistente no las ve (0021).
8. **Inicio:**
   - el Profesional ve "Tu ronda de <especialidad>", con cuántos lleva de
     cuántos y el botón para seguir;
   - Administración y el Master ven "Evoluciones de la semana", con una
     fila por especialidad: cuántos lleva, la última evolución y cuántos
     profesionales con cuenta tiene. Aparecen las especialidades con
     profesionales con cuenta o con evoluciones esa semana. Cada fila
     abre la ronda de esa especialidad, solo para leer.
9. **Catálogo:** se suma "Acompañamiento terapéutico" a las especialidades
   iniciales y, con la migración 0043, a las residencias que ya existían.

## Fuera de esta etapa

- Asignar pacientes a cada profesional (el equipo tratante, F2-CT-01): hoy
  la ronda lista a todos los pacientes activos para cada especialidad.
- Imprimir o exportar las evoluciones del mes por paciente, para las
  auditorías de PAMI.
- Recordatorios a los profesionales.
- Funcionar sin conexión.
