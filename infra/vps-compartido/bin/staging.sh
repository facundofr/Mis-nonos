#!/usr/bin/env bash
# Staging de Mis Nonos en el VPS compartido (O5 de la auditoría).
# Misma imagen y mismo compose que producción; otra base, otros secretos y
# solo datos sintéticos. Sin dominio: túnel SSH a 127.0.0.1:3401.
#
#   staging.sh preparar              una vez: clon del repo y secretos aleatorios
#   staging.sh desplegar <commit>    imagen del commit, migraciones y arranque
#   staging.sh datos                 residencia sintética para entrar a mirar
#   staging.sh probar-copias         copia a S3 (WAL-G + restic) y restauración completa
#   staging.sh e2e <repo> [args]     e2e de Playwright contra staging desde un checkout
#                                    con node_modules (envolver con flock ~/wt/.pesado.lock)
#   staging.sh estado | logs | bajar | subir
#
# Los emails quedan en Mailpit (http://127.0.0.1:8026). Ver README.md.
set -euo pipefail
umask 077

DIR="${STAGING_DIR:-$HOME/residencia360-staging}"
SECRETOS="${STAGING_SECRETOS:-$HOME/residencia360-staging-secrets}"
OVERRIDE="${STAGING_OVERRIDE:-$HOME/bin/mis-nonos/staging.override.yaml}"
PROYECTO=residencia360-staging
RED="${PROYECTO}_default"
IMAGEN_REMOTA="ghcr.io/facundofr/mis-nonos"
DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=comun.sh
source "$DIR_SCRIPTS/comun.sh"

compose() {
  docker compose -p "$PROYECTO" --env-file "$SECRETOS/compose.env" \
    -f "$DIR/infra/compose/production.yaml" -f "$OVERRIDE" "$@"
}

esperar_listo() {
  for _ in $(seq 1 60); do
    if [ "$(curl -fsS -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:3401/api/ready 2>/dev/null || true)" = 200 ]; then
      echo "Staging listo en http://127.0.0.1:3401"
      return 0
    fi
    sleep 5
  done
  echo "Staging no respondió /api/ready en 5 minutos" >&2
  compose ps >&2
  return 1
}

# Certificado de prueba para el STARTTLS de Mailpit (ver staging.override.yaml).
# No es un secreto: solo cifra el SMTP entre contenedores de staging. La clave
# queda legible (644) para el usuario de Mailpit dentro del contenedor.
certificado_mailpit() {
  local dir="$SECRETOS/mailpit-tls"
  [ -f "$dir/cert.pem" ] && return 0
  mkdir -p "$dir"
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=mailpit" \
    -addext "subjectAltName=DNS:mailpit" \
    -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
  chmod 755 "$dir"
  chmod 644 "$dir/key.pem" "$dir/cert.pem"
  echo "Certificado de prueba de Mailpit creado en $dir."
}

preparar() {
  if [ ! -d "$DIR/.git" ]; then
    # umask 022: PostgreSQL (otro usuario dentro del contenedor) lee db/init.
    (umask 022 && git clone --quiet /home/facufr/residencia360 "$DIR")
    git -C "$DIR" remote set-url origin "$(git -C /home/facufr/residencia360 remote get-url origin)"
  fi
  chmod -R go+rX "$DIR/db/init"
  mkdir -p "$SECRETOS"
  chmod 700 "$SECRETOS"
  certificado_mailpit
  if [ -f "$SECRETOS/postgres.env" ]; then
    echo "Los secretos de staging ya existen: no se tocan."
    return 0
  fi
  local pg owner app worker auth walg restic
  pg=$(aleatorio); owner=$(aleatorio); app=$(aleatorio); worker=$(aleatorio)
  auth="$(aleatorio)$(aleatorio)"; walg="$(aleatorio)$(aleatorio)"; restic=$(aleatorio)
  # Mismo valor que producción para el 2FA privilegiado (no es un secreto).
  local dos_fa
  dos_fa=$(grep -m1 '^REQUIRE_PRIVILEGED_2FA=' "$HOME/residencia360-secrets/app.env" 2>/dev/null | cut -d= -f2- || true)
  local s3="AWS_ACCESS_KEY_ID=staging
AWS_SECRET_ACCESS_KEY=staging
AWS_ENDPOINT=http://s3:8333
AWS_REGION=us-east-1
AWS_S3_FORCE_PATH_STYLE=true
WALG_S3_PREFIX=s3://staging/residencia360/base
WALG_LIBSODIUM_KEY=$walg
WALG_LIBSODIUM_KEY_TRANSFORM=hex
WALG_COMPRESSION_METHOD=brotli"
  cat >"$SECRETOS/postgres.env" <<EOF
POSTGRES_DB=residencia360
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$pg
R360_OWNER_PASSWORD=$owner
R360_APP_PASSWORD=$app
R360_WORKER_PASSWORD=$worker
$s3
EOF
  cat >"$SECRETOS/backup.env" <<EOF
$s3
PGHOST=postgres
PGUSER=postgres
PGPASSWORD=$pg
RESTIC_REPOSITORY=s3:http://s3:8333/staging/residencia360/fotos
RESTIC_PASSWORD=$restic
TZ=America/Argentina/Buenos_Aires
EOF
  cat >"$SECRETOS/app.env" <<EOF
APP_URL=http://localhost:3401
LOG_LEVEL=info
DATABASE_URL=postgres://r360_app:$app@postgres:5432/residencia360
DATABASE_URL_WORKER=postgres://r360_worker:$worker@postgres:5432/residencia360
BETTER_AUTH_SECRET=$auth
SMTP_HOST=mailpit
SMTP_PORT=1025
SMTP_SECURITY=starttls
EMAIL_FROM="Mis Nonos (staging) <staging@mis-nonos.test>"
STORAGE_DIR=/data/storage
REQUIRE_PRIVILEGED_2FA=${dos_fa}
EOF
  cat >"$SECRETOS/owner.env" <<EOF
APP_URL=http://localhost:3401
DATABASE_URL_OWNER=postgres://r360_owner:$owner@postgres:5432/residencia360
EOF
  cat >"$SECRETOS/compose.env" <<EOF
# Staging (sin secretos).
APP_IMAGE=residencia360-app:sha-sin-desplegar
APP_DOMAIN=staging.invalid
ACME_EMAIL=staging@mis-nonos.test
PG_ARCHIVE_MODE=on
COMPOSE_PROFILES=backups
SECRETS_DIR=$SECRETOS
EOF
  # Para las e2e contra staging: la base publicada en el loopback.
  cat >"$SECRETOS/e2e.env" <<EOF
E2E_BASE_URL=http://localhost:3401
E2E_MAILPIT_URL=http://localhost:8026
DATABASE_URL_OWNER=postgres://r360_owner:$owner@127.0.0.1:5442/residencia360
EOF
  chmod 600 "$SECRETOS"/*.env
  echo "Secretos de staging creados en $SECRETOS (aleatorios, solo para staging)."
}

imagen_de() {
  local short=$1 imagen="residencia360-app:sha-$1"
  if docker image inspect "$imagen" >/dev/null 2>&1; then
    echo "$imagen"
    return 0
  fi
  local tmp
  tmp="$(mktemp -d)"
  if gh auth token 2>/dev/null | docker --config "$tmp" login ghcr.io -u "$(gh api user --jq .login)" --password-stdin >/dev/null 2>&1 \
     && docker --config "$tmp" pull -q "$IMAGEN_REMOTA:sha-$short" >/dev/null 2>&1; then
    docker tag "$IMAGEN_REMOTA:sha-$short" "$imagen"
    docker rmi "$IMAGEN_REMOTA:sha-$short" >/dev/null 2>&1 || true
  else
    (cd "$DIR" && nice -n 15 docker build --pull -q -t "$imagen" . >/dev/null)
  fi
  rm -rf "$tmp"
  echo "$imagen"
}

desplegar() {
  local destino="${1:?Uso: staging.sh desplegar <commit>}"
  git -C "$DIR" fetch --quiet origin
  (umask 022 && git -C "$DIR" checkout --quiet --detach "$destino")
  chmod -R go+rX "$DIR/db/init"
  local short imagen
  short="$(git -C "$DIR" rev-parse --short=12 HEAD)"
  imagen="$(imagen_de "$short")"
  sed -i "s|^APP_IMAGE=.*|APP_IMAGE=${imagen}|" "$SECRETOS/compose.env"
  export APP_IMAGE="$imagen"
  compose up -d postgres s3 mailpit
  for _ in $(seq 1 30); do
    compose exec -T postgres pg_isready -U postgres -q 2>/dev/null && break
    sleep 2
  done
  # Bucket del S3 local (sin credenciales: solo existe en la red de staging).
  docker run --rm --network "$RED" --entrypoint curl residencia360-postgres:18.6 \
    -fsS -X PUT http://s3:8333/staging >/dev/null 2>&1 || true
  compose run --rm migrate
  compose up -d --remove-orphans
  esperar_listo
  printf '%s %s staging\n' "$(date -u +%FT%TZ)" "$short" >>"$DIR/deploys-staging.log"
}

datos() {
  compose run --rm migrate node dist/tools/create-organization.cjs \
    --residencia "Residencia Demo (staging)" --sede "Sede central" \
    --email admin@staging.test --nombre "Administración Demo"
}

probar_copias() {
  local inicio=$SECONDS
  echo "1/4 Repositorio de fotos (restic) y copias completas"
  compose run --rm --entrypoint restic backup init >/dev/null 2>&1 || true
  compose exec -T backup /usr/local/share/residencia360-backup/backup-db.sh
  compose exec -T backup /usr/local/share/residencia360-backup/backup-files.sh
  compose exec -T postgres psql -U postgres -qAtc "select pg_switch_wal()" >/dev/null
  sleep 10
  echo "2/4 Copias en el S3"
  compose exec -T backup wal-g backup-list
  compose exec -T backup restic snapshots --compact
  echo "3/4 Restauración completa en un volumen nuevo (procedimiento de restauracion.md)"
  local vol="${PROYECTO}_pgdata_prueba_$$" cont="${PROYECTO}-restauracion-$$"
  docker volume create "$vol" >/dev/null
  trap 'docker rm -f "$cont" >/dev/null 2>&1; docker volume rm "$vol" >/dev/null 2>&1' RETURN
  docker run --rm --network "$RED" --env-file "$SECRETOS/backup.env" \
    -v "$vol":/var/lib/postgresql --entrypoint bash residencia360-postgres:18.6 -c '
      set -e
      mkdir -p /var/lib/postgresql/18/docker
      wal-g backup-fetch /var/lib/postgresql/18/docker LATEST
      touch /var/lib/postgresql/18/docker/recovery.signal
      chown -R postgres:postgres /var/lib/postgresql
      chmod 700 /var/lib/postgresql/18/docker'
  docker run -d --name "$cont" --network "$RED" --env-file "$SECRETOS/postgres.env" \
    -v "$vol":/var/lib/postgresql residencia360-postgres:18.6 \
    postgres -c "restore_command=wal-g wal-fetch %f %p" -c "recovery_target_action=promote" >/dev/null
  local ok=""
  for _ in $(seq 1 60); do
    if docker exec "$cont" psql -U postgres -d residencia360 -qAtc "select not pg_is_in_recovery()" 2>/dev/null | grep -q t; then
      ok=1
      break
    fi
    sleep 2
  done
  [ -n "$ok" ] || { echo "La restauración no terminó" >&2; docker logs --tail 30 "$cont" >&2; return 1; }
  echo "4/4 Comparación de conteos (copia restaurada contra staging)"
  docker exec "$cont" psql -U postgres -d residencia360 -Atc "$CONTEO_SQL" >"/tmp/staging-restaurada-$$.txt"
  compose exec -T postgres psql -U postgres -d residencia360 -Atc "$CONTEO_SQL" >"/tmp/staging-actual-$$.txt"
  if diff -q "/tmp/staging-restaurada-$$.txt" "/tmp/staging-actual-$$.txt" >/dev/null; then
    echo "OK: $(wc -l <"/tmp/staging-actual-$$.txt") tablas con las mismas filas, en $((SECONDS - inicio)) s"
  else
    echo "Diferencias (filas escritas después de la copia):"
    diff "/tmp/staging-restaurada-$$.txt" "/tmp/staging-actual-$$.txt" || true
  fi
  rm -f "/tmp/staging-restaurada-$$.txt" "/tmp/staging-actual-$$.txt"
}

# El 2FA de los roles con privilegios (0018): las e2e lo necesitan prendido.
con_2fa() {
  sed -i "s/^REQUIRE_PRIVILEGED_2FA=.*/REQUIRE_PRIVILEGED_2FA=$1/" "$SECRETOS/app.env"
  compose up -d app worker >/dev/null 2>&1
  esperar_listo >/dev/null
}

# e2e contra staging (R4): carga e2e.env y el secreto de firma de staging
# (lo usa la prueba del QR que cambia) sin mostrarlos, prende el 2FA y, al
# terminar (pasen o no), lo deja como estaba.
e2e() {
  local repo=${1:-}
  if [ -z "$repo" ] || [ ! -d "$repo/node_modules" ]; then
    echo "Uso: staging.sh e2e <carpeta del repo con node_modules> [args de playwright]" >&2
    exit 1
  fi
  shift
  # Global: la trap corre al salir del script, cuando la función ya terminó.
  # Se repone el valor exacto: vacío no es false (la app lo toma como prendido).
  if ! grep -q '^REQUIRE_PRIVILEGED_2FA=' "$SECRETOS/app.env"; then
    echo "Falta la línea REQUIRE_PRIVILEGED_2FA= en $SECRETOS/app.env" >&2
    exit 1
  fi
  E2E_2FA_ANTES=$(sed -n 's/^REQUIRE_PRIVILEGED_2FA=//p' "$SECRETOS/app.env")
  trap 'con_2fa "$E2E_2FA_ANTES"; echo "REQUIRE_PRIVILEGED_2FA de staging, como estaba: «$E2E_2FA_ANTES»."' EXIT
  con_2fa true
  (
    set -a
    # shellcheck source=/dev/null
    source "$SECRETOS/e2e.env"
    BETTER_AUTH_SECRET=$(sed -n 's/^BETTER_AUTH_SECRET=//p' "$SECRETOS/app.env" | sed 's/^"//; s/"$//')
    set +a
    cd "$repo"
    E2E_EXTERNAL_SERVER=1 E2E_CHANNEL="${E2E_CHANNEL:-chrome}" corepack pnpm exec playwright test "$@"
  )
}

case "${1:-}" in
  preparar) preparar ;;
  desplegar) desplegar "${2:-}" ;;
  datos) datos ;;
  probar-copias) probar_copias ;;
  e2e) shift; e2e "$@" ;;
  estado) compose ps ;;
  logs) compose logs --since "${2:-30m}" app worker ;;
  bajar) compose stop ;;
  subir) compose up -d && esperar_listo ;;
  *) sed -n '2,14p' "$0"; exit 1 ;;
esac
