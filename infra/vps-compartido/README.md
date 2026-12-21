# Mis Nonos en el VPS compartido

Así corre producción hoy (decisión 0027). Reemplaza a `NOTAS-VPS.md`,
`vps-deploy.sh` y `compose.override.yaml`, que vivían sin versionar en
`/home/facufr/residencia360`.

| Qué                          | Dónde                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------- |
| Dominio                      | `https://mis-nonos.facundofr.com` (nginx del host, Let's Encrypt)                |
| Código desplegado            | `/home/facufr/residencia360` (checkout del commit en producción)                 |
| Secretos                     | `/home/facufr/residencia360-secrets/*.env` (600, nunca en el repo)               |
| App                          | `127.0.0.1:3400`. Contenedores `residencia360-{app,worker,postgres}-1`           |
| Staging                      | `127.0.0.1:3401`. Proyecto `residencia360-staging`, en `~/residencia360-staging` |
| Scripts instalados           | `~/bin/mis-nonos/` (se instalan con `bin/instalar.sh`)                           |
| Copias diarias               | `~/backups/diario/residencia360/` (script del host, 14 días)                     |
| Copias previas a cada deploy | `~/backups/deploy/` (las 10 más nuevas)                                          |
| Historial de despliegues     | `/home/facufr/residencia360/deploys.log`                                         |

Los puertos 80 y 443 los tiene el nginx del host, que comparten otras apps.
Por eso Caddy no se usa (`compose.override.yaml`) y siempre van los dos
`-f`:

```sh
cd /home/facufr/residencia360
compose=(docker compose --env-file /home/facufr/residencia360-secrets/compose.env \
  -f infra/compose/production.yaml -f infra/vps-compartido/compose.override.yaml)
"${compose[@]}" ps
```

## Desplegar

```sh
bash /home/facufr/residencia360/vps-deploy.sh origin/main
```

Llama a `~/bin/mis-nonos/mis-nonos-deploy.sh`, que hace estos pasos:

1. Exige la CI del commit en verde.
2. Baja la imagen de GHCR, que la construye `deploy.yml`.
3. Hace `pg_dump` antes de migrar.
4. Espera a que la app y el worker estén sanos.
5. Conserva las últimas 4 imágenes.

Antes de un cambio con migraciones, corré primero `~/bin/mis-nonos/prueba-restauracion.sh` y el staging. Para volver atrás, ver `docs/runbooks/vuelta-atras.md`.

## Staging

```sh
~/bin/mis-nonos/staging.sh desplegar origin/main   # misma imagen que producción
~/bin/mis-nonos/staging.sh datos                   # residencia sintética
~/bin/mis-nonos/staging.sh probar-copias           # copias a S3 (WAL-G + restic) y restauración
~/bin/mis-nonos/staging.sh bajar                   # apagarlo cuando no se usa
```

**Entrar desde tu computadora:** `ssh -L 3401:127.0.0.1:3401 -L 8026:127.0.0.1:8026 <vps>`, y abrir `http://localhost:3401`. Los emails se ven en `http://localhost:8026`.

**e2e contra staging:** `flock ~/wt/.pesado.lock ~/bin/mis-nonos/staging.sh e2e <checkout del repo con node_modules> [args de playwright]`. Carga `e2e.env` y el secreto de firma de staging (la prueba del QR que cambia firma un código viejo) sin mostrarlos, prende `REQUIRE_PRIVILEGED_2FA` (las e2e lo exigen; staging copia el `false` de producción, decisión 0018) y al terminar, pasen o no, lo deja como estaba. El checkout tiene que estar en el mismo commit que staging.

**Emails de staging:** Mailpit atiende STARTTLS, como el SMTP de producción (la app en modo producción no manda emails sin cifrar). `staging.sh preparar` crea el certificado de prueba en `mailpit-tls/` de la carpeta de secretos. En un staging creado antes de esto: `staging.sh preparar` (solo crea el certificado), `SMTP_SECURITY=starttls` en `app.env`, `E2E_MAILPIT_URL=http://localhost:8026` en `e2e.env` y `staging.sh subir`.

**Datos:** solo sintéticos. Nunca se copian datos de producción a staging.

## Monitoreo

- **`~/bin/monitor-apps.py`** (cada 5 min, para todas las apps del VPS): mira `/api/ready` y avisa por Telegram si no responde.
- **`alertas-mis-nonos.py`** (cada 10 min):
  - avisa los errores de los logs de la app y del worker;
  - avisa los contenedores que no están sanos.
- **Latido externo**, para enterarse si se cae el VPS entero:
  1. Crear un chequeo en healthchecks.io (o similar), con un período de 10 minutos.
  2. Poner `HEARTBEAT_URL=https://hc-ping.com/<uuid>` en `~/residencia360-secrets/monitor.env` (permiso 600).

## Copias

1. **Diaria, en el mismo disco:** `~/bin/backup-diario.sh`.
2. **Restauración de prueba, el día 1 de cada mes:** `prueba-restauracion.sh`, con aviso por Telegram.
3. **Fuera del VPS:** pendiente del bucket. Cuando exista:
   - **Completar las variables:**
     - en `postgres.env` y `backup.env`, las `WALG_*` y `AWS_*` (ver `docs/runbooks/vps.md`);
     - en `backup.env`, además, `PG*` y `RESTIC_*`.
   - **Activar en `compose.env`:**
     - `PG_ARCHIVE_MODE=on`;
     - `COMPOSE_PROFILES=backups`.
   - **Reiniciar la base,** con `"${compose[@]}" up -d`. Es un corte de segundos.
   - **Hacer la puesta en marcha** de `docs/runbooks/restauracion.md`.
   - **Guardar las claves fuera del VPS:** `WALG_LIBSODIUM_KEY` y `RESTIC_PASSWORD`.

   El mecanismo ya está probado de punta a punta en staging con `staging.sh probar-copias`.

## Imagen de la base

`residencia360-postgres:18.6` tiene etiqueta fija y se construye en el VPS, así que el deploy no la toca. Para que tome los cambios de `infra/postgres/Dockerfile` (parches de Debian, versiones de WAL-G o restic), en un horario tranquilo y después de una copia:

```bash
cd ~/residencia360
"${compose[@]}" build postgres
"${compose[@]}" up -d postgres
```

`up -d postgres` recrea la base (y el servicio de copias, si está activo, con `up -d`): es un corte de segundos. Conviene hacerlo junto con la activación de las copias fuera del VPS, que también reinicia la base.

## nginx (requiere sudo)

Los archivos están en `nginx/`. Hacen esto:

- limitan los pedidos por IP;
- aceptan cuerpos de hasta 12 MB y cortan a los 60 s;
- ocultan la versión de nginx;
- registran los accesos sin query string y sin tokens, en `/var/log/nginx/mis-nonos.access.log`.

Instalación:

```sh
sudo cp /etc/nginx/sites-available/mis-nonos.facundofr.com /root/mis-nonos.facundofr.com.antes-0027
sudo cp /home/facufr/residencia360/infra/vps-compartido/nginx/mis-nonos-limites.conf /etc/nginx/conf.d/
sudo cp /home/facufr/residencia360/infra/vps-compartido/nginx/mis-nonos.facundofr.com /etc/nginx/sites-available/
sudo nginx -t && sudo systemctl reload nginx
```

El `reload` no corta las conexiones de las otras apps. Si `nginx -t` falla, no se recarga nada.

**Volver atrás:**

```sh
sudo cp /root/mis-nonos.facundofr.com.antes-0027 /etc/nginx/sites-available/mis-nonos.facundofr.com
sudo rm /etc/nginx/conf.d/mis-nonos-limites.conf
sudo nginx -t && sudo systemctl reload nginx
```

**Comprobar sin sudo:**

- `curl -sI https://mis-nonos.facundofr.com/ingresar | grep -i '^server:'` tiene que decir `nginx`, sin versión.
- Un POST de 13 MB tiene que devolver 413.

El `access.log` general viejo todavía tiene URL con tokens, ya vencidos. Rota solo con logrotate.
