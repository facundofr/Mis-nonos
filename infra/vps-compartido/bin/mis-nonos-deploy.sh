#!/usr/bin/env bash
# Despliegue de Mis Nonos en el VPS compartido (reemplaza al vps-deploy.sh
# que vivía sin versionar en ~/residencia360). Ver README.md de esta carpeta
# y docs/runbooks/vuelta-atras.md.
#
# Uso:
#   mis-nonos-deploy.sh <commit>            # por ejemplo origin/main o un sha
#   mis-nonos-deploy.sh <commit> --sin-ci   # solo para volver atrás con urgencia
#
# Pasos (O3, O4 y O8 de la auditoría):
#   1. La CI del commit tiene que estar en verde (gh).
#   2. Imagen: la baja de GHCR (la construye GitHub Actions); si no está,
#      la compila acá, con prioridad baja.
#   3. Copia de la base y de los roles ANTES de migrar (~/backups/deploy).
#   4. Migraciones, reinicio de app y worker, y espera a que respondan.
#   5. Conserva las últimas 4 imágenes (la actual y 3 para volver atrás).
#   6. Anota el despliegue en deploys.log.
#
# Se instala en ~/bin (instalar.sh) y se corre desde ahí: así el "git
# checkout" no cambia el script mientras se ejecuta.
set -euo pipefail
umask 077

BASE="${BASE:-/home/facufr/residencia360}"
SECRETOS="${SECRETOS:-/home/facufr/residencia360-secrets}"
CONFIG="$SECRETOS/compose.env"
REPO="facundofr/Mis-nonos"
IMAGEN_REMOTA="ghcr.io/facundofr/mis-nonos"
COPIAS="${COPIAS:-$HOME/backups/deploy}"
PROD_DB=residencia360-postgres-1
PROD_APP=residencia360-app-1
CONSERVAR_IMAGENES=4

destino="${1:?Uso: mis-nonos-deploy.sh <commit> [--sin-ci]}"
opcion="${2:-}"

exec 9>"$HOME/.mis-nonos-deploy.lock"
flock -n 9 || { echo "Ya hay un despliegue en curso." >&2; exit 1; }

cd "$BASE"
git fetch --quiet origin
git checkout --quiet --detach "$destino"
commit="$(git rev-parse HEAD)"
short="${commit:0:12}"
anterior="$(docker inspect "$PROD_APP" --format '{{.Config.Image}}' 2>/dev/null || echo ninguna)"
echo "Desplegando $short (en producción: $anterior)"

# --- 1. CI en verde -----------------------------------------------------------
if [ "$opcion" != "--sin-ci" ]; then
  estado="$(gh run list -R "$REPO" --commit "$commit" --workflow ci.yml --limit 1 \
    --json status,conclusion --jq '.[0] | "\(.status) \(.conclusion)"' 2>/dev/null || true)"
  if [ "$estado" != "completed success" ]; then
    echo "La CI del commit $short no está en verde (${estado:-sin corrida}). No se despliega." >&2
    echo "Para volver atrás con urgencia: mis-nonos-deploy.sh <commit> --sin-ci" >&2
    exit 1
  fi
  echo "CI en verde."
fi

# --- 2. Imagen ----------------------------------------------------------------
imagen="residencia360-app:sha-${short}"
if docker image inspect "$imagen" >/dev/null 2>&1; then
  echo "La imagen $imagen ya está en el servidor."
else
  # Credencial temporal: el token de gh no queda guardado en ~/.docker.
  docker_tmp="$(mktemp -d)"
  trap 'rm -rf "$docker_tmp"' EXIT
  if gh auth token 2>/dev/null | docker --config "$docker_tmp" login ghcr.io -u "$(gh api user --jq .login)" --password-stdin >/dev/null 2>&1 \
     && docker --config "$docker_tmp" pull -q "$IMAGEN_REMOTA:sha-${short}" >/dev/null 2>&1; then
    docker tag "$IMAGEN_REMOTA:sha-${short}" "$imagen"
    docker rmi "$IMAGEN_REMOTA:sha-${short}" >/dev/null 2>&1 || true
    echo "Imagen bajada de GHCR."
  else
    echo "No está en GHCR: se compila en este servidor (prioridad baja)."
    nice -n 15 docker build --pull -t "$imagen" .
  fi
  rm -rf "$docker_tmp"
  trap - EXIT
fi

# --- 3. Copia antes de migrar -------------------------------------------------
mkdir -p "$COPIAS"
marca="$(date -u +%Y%m%dT%H%M%SZ)"
copia="$COPIAS/residencia360-predeploy-$marca-$short"
docker exec "$PROD_DB" pg_dumpall -U postgres --roles-only >"$copia-roles.sql"
docker exec "$PROD_DB" pg_dump -U postgres -d residencia360 -Fc >"$copia.dump.tmp"
docker exec -i "$PROD_DB" pg_restore -l <"$copia.dump.tmp" >/dev/null
mv "$copia.dump.tmp" "$copia.dump"
echo "Copia previa: $copia.dump ($(du -h "$copia.dump" | cut -f1))"
# Retención: las 10 copias previas más nuevas.
ls -t "$COPIAS"/residencia360-predeploy-*.dump 2>/dev/null | tail -n +11 | while read -r vieja; do
  rm -f "$vieja" "${vieja%.dump}-roles.sql"
done

# --- 4. Migraciones y reinicio ------------------------------------------------
override=infra/vps-compartido/compose.override.yaml
# Un commit anterior a esta carpeta (vuelta atrás) usa el override viejo, sin versionar.
[ -f "$override" ] || override=infra/compose/compose.override.yaml
compose=(docker compose --env-file "$CONFIG" -f infra/compose/production.yaml -f "$override")

export APP_IMAGE="$imagen"
# Queda anotada en compose.env: un "docker compose up" a mano no vuelve a una versión vieja.
sed -i "s|^APP_IMAGE=.*|APP_IMAGE=${APP_IMAGE}|" "$CONFIG"

"${compose[@]}" run --rm migrate
"${compose[@]}" up -d --remove-orphans

echo "Esperando que la app y el worker respondan…"
listo=""
for _ in $(seq 1 60); do
  salud_app="$(docker inspect "$PROD_APP" --format '{{.State.Health.Status}}' 2>/dev/null || true)"
  salud_worker="$(docker inspect residencia360-worker-1 --format '{{.State.Health.Status}}' 2>/dev/null || true)"
  listo_http="$(curl -fsS -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:3400/api/ready 2>/dev/null || true)"
  if [ "$salud_app" = healthy ] && [ "$salud_worker" = healthy ] && [ "$listo_http" = 200 ]; then
    listo=1
    break
  fi
  sleep 5
done
"${compose[@]}" ps
if [ -z "$listo" ]; then
  echo "ATENCIÓN: la app o el worker no quedaron sanos en 5 minutos (app=$salud_app worker=$salud_worker ready=$listo_http)." >&2
  echo "Volver atrás: mis-nonos-deploy.sh ${anterior#residencia360-app:sha-} --sin-ci  (ver docs/runbooks/vuelta-atras.md)" >&2
  exit 1
fi

# --- 5. Imágenes viejas ------------------------------------------------------
docker images residencia360-app --format '{{.CreatedAt}}\t{{.Repository}}:{{.Tag}}' \
  | sort -r | cut -f2 | grep ':sha-' | tail -n +$((CONSERVAR_IMAGENES + 1)) \
  | while read -r vieja; do
      [ "$vieja" = "$imagen" ] || docker rmi "$vieja" >/dev/null 2>&1 || true
    done

# --- 6. Registro --------------------------------------------------------------
printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$short" "$(id -un)" >>"$BASE/deploys.log"
echo "Listo: ${short} en producción. Anterior: ${anterior}. Historial en ${BASE}/deploys.log"
