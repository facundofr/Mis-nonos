# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Personal de la residencia**: cargan y consultan los datos de los
  pacientes, registran atenciones y evoluciones y actúan ante una
  emergencia. Muchos son mayores o tienen poca experiencia técnica.
- **Dirección y administración**: supervisan la operación, gestionan
  usuarios y roles, el personal y su fichaje, y revisan las solicitudes de
  ingreso.
- **Familias**: solo en la landing pública de cada residencia, para mandar
  una solicitud de ingreso. No tienen cuenta.

Roles: Master, Administración, Profesional (con su profesión: "Profesional
· Kinesiólogo") y Asistente. La matriz está en `lib/auth/permissions.ts`
(decisión 0021).

## Product Purpose

Plataforma web para digitalizar la operación de una residencia de adultos
mayores: quién vive ahí y qué necesita, cómo contactar a su familia ante
una emergencia y qué pasó en cada turno. Todo queda registrado con autor,
fecha y hora, sin borrados silenciosos.

Éxito del MVP (fase 1): que la residencia piloto lo use todos los días para
consultar a sus residentes, actuar en emergencias y pasar el turno, y que
pague por él.

## Positioning

No compite como "el sistema que hace todo". Nace del trabajo real de una
residencia (Mis Nonos) y de sus papeles: el legajo de ingreso, el
reglamento y los consentimientos PAMI pasan tal cual a datos. Se apoya en
ser simple de aprender, en tener la ficha de emergencia a un toque y en
dejar trazado cada cambio. La ventaja definitiva se valida con entrevistas
y con el piloto, no se supone.

## Operating Context

- Hoy la carga se hace sobre todo en una oficina tranquila, en
  computadora, pasando datos al sistema. Igual, el diseño es **mobile
  first**: cada pantalla tiene que funcionar bien en un celular.
- Navegación: en el celular, barra inferior fija (Inicio · Pacientes ·
  Evoluciones · Más); en escritorio, menú lateral por secciones.
- Se puede instalar en el celular como app (manifest, decisión 0028), sin
  modo offline ni notificaciones push.
- Modo claro y oscuro (Más › Apariencia: Claro, Oscuro o Sistema).
- Fuentes de los datos: ficha de ingreso de Mis Nonos SRL, obligaciones de
  las partes, consentimiento y acta compromiso PAMI (Apéndice E).
- Emergencias: el servicio contratado (Medicardio) es el primer botón de la
  ficha de emergencia.

## Capabilities and Constraints

- Alcance actual: acceso con 2FA para quienes gestionan, usuarios y roles,
  institución, pacientes y contactos, ingreso guiado y legajo, solicitudes
  de ingreso (carga manual y landing pública), ficha y registro de
  emergencias, atenciones de profesionales, evoluciones semanales por
  especialidad (decisión 0026), especialidades y profesionales externos,
  personal con fichaje por QR (impreso o en una pantalla que cambia) e
  historial y horas por mes en CSV (0020, 0025 y 0030), indicadores del
  mes para la dirección (0031), cumpleaños de la semana en Inicio (0032),
  signos vitales y controles con gráficos y rangos de referencia (0033),
  alertas por reglas (baja de peso, emergencias repetidas y controles fuera
  de rango) para Master y Administración (0034), equipo tratante por
  paciente y ronda del Profesional con sus pacientes asignados (0035),
  tareas con responsable, turno y repetición, que se crean también desde la
  evolución y se deshacen si se marcaron por error (0036 y 0038),
  avisos dentro de la app y por email, registro de cambios y guía de uso
  según el rol (0038).
- Se quitaron el abono, las novedades y la sección Enfermería (decisión
  0024). El traspaso de turno está oculto y no abre ni por URL (0023 y
  0028).
- Los módulos futuros (medicación, historia clínica, portal de
  familias…) no aparecen en la interfaz hasta que funcionen.
- Cada pantalla tiene estados de carga, error, vacío y éxito.
- Multi-residencia con datos aislados por residencia; la landing pública
  vive en `/residencia/<dirección>` (decisión 0016).
- Stack fijado: Next.js 16, PostgreSQL, Tailwind, shadcn/ui (decisión 0001).
- Sin modo offline hasta validar que haga falta.
- Términos: "paciente", "evolución", "atención", "control" (de signos
  vitales), "ficha de emergencia", "legajo", "solicitud de ingreso",
  "responsable", "fichaje".

## Brand Commitments

- El nombre visible del producto es siempre **Mis Nonos**
  (`lib/brand.ts`). "Residencia360" queda solo como nombre interno del
  proyecto.
- Voz: español rioplatense, simple y directo, sin jerga técnica ni
  hospitalaria.
- La sensación buscada es profesional, tranquila y clara, sin parecer un
  sistema hospitalario complejo (sección 13.1).
- El diseño de referencia está en `project/` (canvas "Mis Nonos — Diseño
  del MVP"); no se modifica ni se importa.

## Evidence on Hand

- Modelo real del legajo de ingreso y reglas de Mis Nonos (Apéndice E).
- Pantallas de referencia en `project/*.dc.html`.
- No hay testimonios, clientes adicionales, métricas ni precios
  confirmados: no inventarlos.
- Nunca datos reales de residentes; en ejemplos y pruebas, solo datos
  ficticios marcados como tales.
- Contenido de la landing de Mis Nonos pendiente (DC-19); aviso de
  privacidad en borrador hasta revisión legal (F0-07).

## Product Principles

1. **Pocos pasos por tarea.** Lo frecuente se hace rápido y sin pensar.
2. **Lo urgente, a un toque.** La emergencia y los contactos nunca quedan
   enterrados.
3. **Todo queda trazado.** Cada cambio tiene autor, fecha y hora; nada se
   borra en silencio.
4. **Del papel real, no de la imaginación.** Los flujos copian cómo
   trabaja hoy la residencia.
5. **Solo lo que funciona.** No se muestran módulos ni métricas sin una
   decisión que ayuden a tomar.

## Accessibility & Inclusion

- Usuarios mayores o poco técnicos: letra legible y generosa, contraste
  suficiente, botones grandes, lenguaje simple y pocas pantallas por tarea.
- No depender solo del color para mostrar estado o prioridad; íconos con
  texto cuando la acción no es obvia.
- Navegación por teclado y lectura con zoom (sección 17.3).
- Confirmar operaciones destructivas y dar feedback inmediato al guardar.
- Mensajes de error claros ante conexión irregular.
