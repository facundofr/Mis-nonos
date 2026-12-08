# 0027 — Infraestructura del VPS compartido

- **Fecha:** 08/12/2026
- **Estado:** aceptada. Sale de la auditoría integral del 08/12/2026
  (hallazgos S1, S3, S4, B1, O2 a O8, D1 a D3). Amplía 0006.

## Contexto

Producción no corre la infraestructura que describe el repositorio (Caddy,
WAL-G con S3, imagen en GHCR, staging aparte). Corre en un VPS compartido
con otras apps, detrás del nginx del host, con un script de copias del host
y un `vps-deploy.sh` sin versionar que compilaba la imagen en el servidor.
Cada control que se agregaba al repositorio no llegaba a producción.

## Decisiones

1. **La configuración real del VPS queda versionada** en
   `infra/vps-compartido/`: el override de Compose, el sitio de nginx, el
   despliegue, el staging, las alertas y la restauración de prueba. Sin
   secretos: esos siguen en `~/residencia360-secrets` (archivos 600).
2. **Proxy: nginx del host, endurecido** (no Caddy, porque 80/443 los
   comparten otras apps): límite de pedidos por IP (600/min y 120 POST/min,
   más holgado que la auditoría porque el personal comparte la IP del wifi),
   cuerpo de 12 MB, timeouts de 60 s, `server_tokens off` y registro sin
   query string ni tokens en la ruta. Instalarlo requiere sudo.
3. **IP del cliente:** el último valor de `X-Forwarded-For`, que agrega el
   proxy; los anteriores los puede inventar el cliente (B1).
4. **Imagen:** la construye GitHub Actions en cada commit de `main` y la
   publica en GHCR (`deploy.yml`). El VPS la baja con una credencial
   temporal; si no está, la compila con prioridad baja.
5. **Despliegue manual, con controles:** lo corre una persona en el VPS con
   `mis-nonos-deploy.sh <commit>`, que exige la CI en verde, hace `pg_dump`
   antes de migrar, espera a que app y worker estén sanos y conserva las
   últimas 4 imágenes para volver atrás (`docs/runbooks/vuelta-atras.md`).
   GitHub no tiene acceso SSH al servidor.
6. **Límites de memoria y CPU** por contenedor (app 640 MB y 1 CPU, worker
   320 MB, base 768 MB).
7. **Staging en el mismo VPS** (`staging.sh`): mismo compose e imagen, en
   `127.0.0.1:3401`, con datos sintéticos, Mailpit y un S3 local (SeaweedFS)
   para probar las copias externas. Se apaga cuando no se usa.
8. **Copias:**
   - sigue la copia diaria del host (`~/bin/backup-diario.sh`, 14 días);
   - restauración de prueba automática el día 1 de cada mes
     (`prueba-restauracion.sh`): restaura en un PostgreSQL descartable,
     compara conteos por tabla y levanta la app contra la copia;
   - las copias **fuera del VPS** usan el servicio `backup` del repositorio
     (WAL-G para la base, con WAL continuo, y restic para las fotos), probado
     en staging. En producción se activa cuando haya un bucket S3 externo:
     requiere reiniciar la base una vez.
9. **Monitoreo:** `monitor-apps.py` del host revisa `/api/ready` cada 5
   minutos; `alertas-mis-nonos.py` avisa por Telegram errores de los logs y
   contenedores enfermos, y manda un latido a un servicio externo (cuando se
   configure) para enterarse si se cae el VPS entero.

## Qué no se cambia

- **Límites de intentos en memoria** (B4): con una sola instancia alcanzan.
  Un deploy los reinicia, lo que solo afloja el límite unos minutos. Se
  pasan a PostgreSQL si algún día hay dos instancias de la app.
- **Retención de `audit_events`:** no se purga hasta tener el criterio
  legal (historia clínica, S6 de la auditoría).
