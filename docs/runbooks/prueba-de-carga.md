# Prueba de carga (staging)

Mide cómo responde la app cuando varias personas del personal la usan a la
vez. Es la E16 del roadmap de la auditoría. **Se corre solo contra
staging**: el VPS es compartido con otras apps, así que se hace corta y en
un horario tranquilo. Nunca contra producción: los dos scripts se niegan a
correr si la URL es la de producción.

## Qué simula

- Cada «persona» (usuario virtual de k6) recorre las pantallas de todos los
  días:
  - Inicio, Pacientes y la ficha (Resumen y Evoluciones);
  - Evoluciones, Avisos y Fichaje;
  - al final, `/api/ready` y la página pública.
- Entre una pantalla y otra hace una pausa de 1 a 3 segundos.
- Hay 10 personas a la vez durante 2 minutos y medio, y después 20 durante 1 minuto y medio. Son varias veces lo que se espera en el piloto (una residencia con unas 15 personas en total, pocas a la vez).
- La prueba solo lee: no carga datos.
- Todas las personas usan la misma sesión, la de una administradora de una
  residencia ficticia, que es quien ve el Inicio más completo.

**Umbrales** (si alguno no se cumple, k6 termina con error):

| Medida                                                      | Umbral          |
| ----------------------------------------------------------- | --------------- |
| Pedidos fallidos                                            | menos del 1 %   |
| Verificaciones (respuesta 200, sin redirigir a `/ingresar`) | más del 99 %    |
| Pantallas, p95                                              | menos de 1,5 s  |
| `/api/ready`, p95                                           | menos de 300 ms |

## Cómo se corre

Desde una copia del repositorio en el commit desplegado en staging:

```sh
# 1. Sesión de una residencia ficticia nueva (Playwright, igual que las e2e).
#    La sesión queda FUERA del repositorio y solo vale en staging.
set -a; . ~/residencia360-staging-secrets/e2e.env; set +a
mkdir -p ~/carga && chmod 700 ~/carga
E2E_EXTERNAL_SERVER=1 E2E_CHANNEL=chrome CARGA_SESION=$HOME/carga/sesion.json \
  corepack pnpm exec playwright test -c tests/load/playwright.config.ts

# 2. El recorrido con k6 (imagen fijada), con medio núcleo como máximo.
#    Corre con tu usuario: la sesión queda legible solo para vos (600).
flock ~/wt/.pesado.lock docker run --rm --network host --cpus 0.5 --user "$(id -u):$(id -g)" \
  -v "$PWD/tests/load:/scripts:ro" -v "$HOME/carga:/sesion:ro" \
  -e BASE_URL=http://localhost:3401 \
  grafana/k6:1.8.3@sha256:2cd9cd09e4119340a122aaf06f30cf3009c19db23b87954909fba0d3eda58e08 \
  run /scripts/recorrido.js

# 3. Borrar la sesión.
rm -f ~/carga/sesion.json
```

Mientras corre, en otra terminal: `docker stats --no-stream` cada tanto,
para ver la memoria y la CPU de la app, del worker y de Postgres.

`MAX_VUS` cambia el máximo de personas a la vez (`-e MAX_VUS=40`).

## Resultados

Anotar cada corrida: fecha, commit, personas, p95 por pantalla, errores y
el pico de memoria y CPU.

| Fecha      | Commit       | Personas       | Pedidos | Fallidos | p95 pantallas          | p95 `/api/ready` | Pico app (memoria / CPU)                    | Resultado                                                                 |
| ---------- | ------------ | -------------- | ------- | -------- | ---------------------- | ---------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| 09/12/2026 | 1984bc3 (R2) | 10, después 20 | 1.908   | 0 %      | 1,36 s (máximo 5,05 s) | 509 ms ✗         | 274 MiB de 512 / al tope de su medio núcleo | Pantallas y errores dentro del umbral; `/api/ready` lo supera (ver abajo) |

### Lectura de la corrida del 09/12

- **Sin errores:** todas las respuestas fueron 200, con la sesión válida en
  cada pantalla. La memoria no fue problema: la app llegó a 274 MiB de 512,
  el worker a 87 MiB y Postgres a 132 MiB.
- **El límite es la CPU:**
  - La app de staging tiene **medio núcleo** y pasó la prueba al tope.
  - El VPS tenía una carga de 5,5 sobre 2 núcleos (las e2e recién
    terminadas, k6 mismo y SeaweedFS).
  - Con la app saturada, hasta `/api/ready` espera su turno: el p95 de
    509 ms no es la base sino la cola de Node.
  - La mediana de las pantallas fue de 117 ms.
- **En producción:** la app tiene **un núcleo entero** (el doble) y el
  piloto espera bastante menos que 20 personas a la vez navegando sin
  parar. No hace falta cambiar nada para el piloto.
- **Cuándo volver a correrla:** si se suman residencias o personal, o si
  una pantalla nueva hace consultas pesadas. Si el p95 de las pantallas
  pasa de 1,5 s con la carga esperada, el primer paso es subir la CPU de
  la app (`cpus` en el override) antes que optimizar.
