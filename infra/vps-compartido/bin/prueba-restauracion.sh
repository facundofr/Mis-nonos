#!/usr/bin/env bash
# Restauración de prueba de Mis Nonos (D2 de la auditoría, F1-QA-05).
#
# Restaura la copia en un PostgreSQL descartable, sin red hacia afuera, y
# comprueba que:
#   1. los roles y la base se restauran sin errores;
#   2. están las mismas tablas que en producción, con la misma cantidad de
#      migraciones aplicadas;
#   3. ninguna tabla tiene más filas que en producción (la copia es anterior)
#      y las diferencias se informan (solo conteos, nunca el contenido);
#   4. la app de producción arranca contra la copia y /api/ready responde 200.
# Después borra todo lo que creó y avisa el resultado por Telegram.
#
# Uso:
#   prueba-restauracion.sh                 # la última copia diaria
#   prueba-restauracion.sh <carpeta>       # una copia manual (*-db*.dump y *-roles*.sql)
#   SIN_AVISO=1 prueba-restauracion.sh     # sin Telegram (por ejemplo, desde el deploy)
#
# Lo corre el crontab de facufr el día 1 de cada mes (ver README.md).
set -euo pipefail
umask 077

DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=comun.sh
source "$DIR_SCRIPTS/comun.sh"

SECRETOS="${SECRETOS:-$HOME/residencia360-secrets}"
COPIAS="${COPIAS:-$HOME/backups/diario/residencia360}"
REGISTRO="${REGISTRO:-$HOME/backups/diario/restauraciones.log}"
PROD_DB=residencia360-postgres-1
PROD_APP=residencia360-app-1

inicio=$(date +%s)
sufijo="$(date +%Y%m%d%H%M%S)-$$"
red="r360-restauracion-$sufijo"
base="r360-restauracion-db-$sufijo"
app="r360-restauracion-app-$sufijo"
tmp="$(mktemp -d)"

limpiar() {
  docker rm -f "$app" "$base" >/dev/null 2>&1 || true
  docker network rm "$red" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap limpiar EXIT

fallar() {
  local motivo="$1"
  local seg=$(($(date +%s) - inicio))
  printf '%s FALLO %s (%ss) %s\n' "$(date -u +%FT%TZ)" "${copia_db:-?}" "$seg" "$motivo" >>"$REGISTRO"
  echo "FALLO: $motivo" >&2
  [ -n "${SIN_AVISO:-}" ] || avisar "❌ Restauración de prueba de Mis Nonos FALLÓ: $motivo. Ver $REGISTRO"
  exit 1
}

# --- 1. Elegir la copia -------------------------------------------------------
if [ $# -ge 1 ]; then
  copia_db=$(ls -t "$1"/*-db*.dump 2>/dev/null | head -1 || true)
  copia_roles=$(ls -t "$1"/*-roles*.sql 2>/dev/null | head -1 || true)
else
  copia_db=$(ls -t "$COPIAS"/residencia360-db-*.dump 2>/dev/null | head -1 || true)
  dia=$(basename "${copia_db:-x}" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' || true)
  copia_roles="$COPIAS/residencia360-roles-$dia.sql"
fi
[ -s "${copia_db:-}" ] || fallar "no encontré la copia de la base"
[ -s "${copia_roles:-}" ] || fallar "no encontré la copia de los roles"
echo "Copia: $copia_db"

imagen_db=$(docker inspect "$PROD_DB" --format '{{.Config.Image}}')
imagen_app=$(docker inspect "$PROD_APP" --format '{{.Config.Image}}')

# --- 2. PostgreSQL descartable, en una red interna (sin salida) ---------------
docker network create --internal "$red" >/dev/null
printf 'POSTGRES_PASSWORD=%s\n' "$(aleatorio)" >"$tmp/db.env"
docker run -d --name "$base" --network "$red" --env-file "$tmp/db.env" \
  --memory 512m "$imagen_db" >/dev/null

for _ in $(seq 1 90); do
  if docker logs "$base" 2>&1 | grep -q 'init process complete' \
     && docker exec "$base" pg_isready -U postgres -q 2>/dev/null; then
    listo=1
    break
  fi
  sleep 1
done
[ -n "${listo:-}" ] || fallar "el PostgreSQL descartable no arrancó"

# --- 3. Roles y base ----------------------------------------------------------
# El rol postgres ya existe: ese es el único error esperable.
docker exec -i "$base" psql -U postgres -q -v ON_ERROR_STOP=0 <"$copia_roles" 2>"$tmp/roles.err" >/dev/null || true
if grep -v 'role "postgres" already exists' "$tmp/roles.err" | grep -q 'ERROR'; then
  fallar "errores al restaurar los roles"
fi
docker exec "$base" createdb -U postgres -O r360_owner residencia360
if ! docker exec -i "$base" pg_restore -U postgres -d residencia360 --exit-on-error <"$copia_db" 2>"$tmp/restore.err"; then
  fallar "pg_restore terminó con error: $(head -c 300 "$tmp/restore.err" | tr '\n' ' ')"
fi

# --- 4. Tablas y filas (solo conteos) -----------------------------------------
docker exec "$base" psql -U postgres -d residencia360 -Atc "$CONTEO_SQL" >"$tmp/copia.txt"
docker exec "$PROD_DB" psql -U postgres -d residencia360 -Atc "$CONTEO_SQL" >"$tmp/prod.txt"
migr_copia=$(docker exec "$base" psql -U postgres -d residencia360 -Atc 'select count(*) from drizzle.__drizzle_migrations')
migr_prod=$(docker exec "$PROD_DB" psql -U postgres -d residencia360 -Atc 'select count(*) from drizzle.__drizzle_migrations')

tablas_copia=$(cut -d'|' -f1 "$tmp/copia.txt")
tablas_prod=$(cut -d'|' -f1 "$tmp/prod.txt")
[ "$tablas_copia" = "$tablas_prod" ] || fallar "las tablas de la copia no coinciden con las de producción"
# Una migración nueva aplicada después de la copia explica una diferencia: se informa, no falla.
nota_migr=""
[ "$migr_copia" = "$migr_prod" ] || nota_migr=" (producción tiene $migr_prod migraciones y la copia $migr_copia)"

total_copia=0
diferencias=()
while IFS='|' read -r tabla filas_copia; do
  filas_prod=$(grep -m1 "^${tabla}|" "$tmp/prod.txt" | cut -d'|' -f2)
  total_copia=$((total_copia + filas_copia))
  if [ "$filas_copia" -gt "$filas_prod" ]; then
    fallar "la tabla $tabla tiene más filas en la copia ($filas_copia) que en producción ($filas_prod)"
  fi
  [ "$filas_copia" = "$filas_prod" ] || diferencias+=("$tabla: $filas_copia/$filas_prod")
done <"$tmp/copia.txt"
cantidad_tablas=$(wc -l <"$tmp/copia.txt")

# --- 5. La app arranca contra la copia ----------------------------------------
# Mismo app.env de producción, con la base apuntando al contenedor descartable.
# La red es interna: no puede mandar emails ni salir a internet.
sed -E "s#@[A-Za-z0-9_.-]+:5432/#@${base}:5432/#" "$SECRETOS/app.env" >"$tmp/app.env"
docker run -d --name "$app" --network "$red" --env-file "$tmp/app.env" \
  --read-only --tmpfs /tmp --tmpfs /app/.next/cache:uid=1000,gid=1000 --tmpfs /data/storage:uid=1000,gid=1000 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  --memory 512m "$imagen_app" node server.js >/dev/null
rm -f "$tmp/app.env"

app_ok=""
for _ in $(seq 1 60); do
  if docker exec "$app" node -e "fetch('http://127.0.0.1:3000/api/ready').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    app_ok=1
    break
  fi
  sleep 1
done
[ -n "$app_ok" ] || fallar "la app no respondió /api/ready contra la copia"

# --- 6. Resultado -------------------------------------------------------------
seg=$(($(date +%s) - inicio))
detalle="${#diferencias[@]} tablas con filas nuevas desde la copia"
[ ${#diferencias[@]} -eq 0 ] && detalle="mismas filas que producción"
printf '%s OK %s (%ss) %s tablas, %s filas, %s migraciones; %s%s\n' \
  "$(date -u +%FT%TZ)" "$copia_db" "$seg" "$cantidad_tablas" "$total_copia" "$migr_copia" "$detalle" "$nota_migr" >>"$REGISTRO"
echo "OK en ${seg}s: $cantidad_tablas tablas, $total_copia filas, $migr_copia migraciones; $detalle$nota_migr"
[ ${#diferencias[@]} -eq 0 ] || printf '  %s\n' "${diferencias[@]}"
[ -n "${SIN_AVISO:-}" ] || avisar "✅ Restauración de prueba de Mis Nonos OK en ${seg}s: $cantidad_tablas tablas, $total_copia filas, la app respondió /api/ready. Copia: $(basename "$copia_db")"
