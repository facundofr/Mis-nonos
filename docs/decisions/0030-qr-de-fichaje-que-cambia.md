# 0030 — QR de fichaje que cambia, en una pantalla de la entrada

- **Fecha:** 09/12/2026
- **Estado:** aceptada. Es C7 del roadmap: el siguiente paso que preveía
  0020 («Riesgos») si una foto del QR impreso alcanzaba para fichar desde
  otro lado. Amplía 0020.

## Decisiones

1. **Dos modos, por sede** (`sites.attendance_qr_mode`, migración 0051), en
   Configuración › Asistencia con QR (`settings.manage`):
   - **«QR impreso»** (`printed`): lo de siempre (0020). Es el valor por
     defecto: en las residencias que ya existían no cambia nada.
   - **«QR en pantalla que cambia»** (`rotating`): la pantalla fija de la
     entrada (`/pantalla/<código>`, 0020) muestra un QR que cambia cada
     30 s. El impreso deja de servir.
2. **El código de la pantalla** va en el mismo enlace, `/fichar/<código>`,
   con la forma `<segundos>.<firma>`:
   - la firma es un HMAC-SHA256 de la residencia, la sede, el código fijo
     de la sede y la hora en que se armó;
   - la clave sale de `BETTER_AUTH_SECRET` con HKDF y un contexto propio
     (`attendance-qr-v1`), como los enlaces a archivos: no hay un secreto
     nuevo ni en el repositorio ni en el servidor;
   - el servidor lo acepta solo si tiene **menos de 60 s** en el momento de
     fichar (al tocar «Registrar entrada» o «Registrar salida»), y solo en
     la residencia y la sede que lo armaron. Un código de otra residencia,
     armado con otra clave o tocado, no vale;
   - la lógica está en `features/attendance/rotating-code.ts`, sin base de
     datos.
3. **La pantalla no tiene sesión** (así no se cierra sola), pero necesita
   saber de qué sede es y en qué modo está:
   - lo pregunta con `app.attendance_kiosk_site(<código fijo>)` (migración
     0052), una función que solo ejecuta el rol sin login `r360_public`,
     como el formulario público (0033). Devuelve la residencia, la sede y
     el modo, solo si las dos siguen activas; no lee nada más;
   - pide un QR nuevo cada 30 s (`router.refresh()`). Si se corta la
     conexión, a los 55 s deja de mostrar el QR viejo y avisa «Sin
     conexión»;
   - si el código del enlace ya no es el vigente, avisa que hay que abrir
     el enlace nuevo, en lugar de mostrar un QR que no anda.
4. **Al pasar al QR que cambia, también cambia el código fijo.** Si no, una
   foto del QR impreso daría el código para abrir la pantalla desde
   cualquier lado y fichar con códigos vigentes. Hay que abrir en la
   pantalla de la entrada el enlace nuevo (Fichaje › Mostrar el QR en una
   pantalla). Al volver al QR impreso, el código no cambia: hay que
   imprimir el QR otra vez.
5. **Auditoría:** el cambio de modo queda como `attendance.qr_mode_changed`
   (antes y después, y si cambió el código). Los códigos nunca van a la
   auditoría ni a los logs.
6. Lo demás sigue como en 0020: abrir el enlace no registra nada, la hora
   es la del servidor, el doble toque no se repite y el botón vale 5
   minutos (con el QR que cambia, además, el código tiene que tener menos
   de 60 s).

## Riesgos y límites

- **Hay que fichar rápido:** con el código de hace 30 s quedan 30 s para
  tocar el botón. Si alguien tiene que iniciar sesión, el código puede
  vencer: la pantalla le pide escanear de nuevo y ya tiene la sesión.
- **El enlace de la pantalla es el secreto:** quien lo tenga puede abrir la
  pantalla en otro lado. Lo ve solo Administración (Fichaje y
  Configuración); si se filtra, «Cambiar el código» lo deja sin efecto.
- **Alguien manda la foto del QR por WhatsApp en el momento:** sirve
  menos de un minuto. Para impedirlo del todo haría falta saber dónde
  está el teléfono (ubicación o red de la residencia), que queda fuera.
