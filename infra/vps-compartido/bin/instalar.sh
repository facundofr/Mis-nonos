#!/usr/bin/env bash
# Instala los scripts de esta carpeta en ~/bin/mis-nonos y sus tareas en el
# crontab de facufr. Se puede correr las veces que haga falta (no duplica).
#   bash infra/vps-compartido/bin/instalar.sh
set -euo pipefail
ORIGEN="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESTINO="$HOME/bin/mis-nonos"
mkdir -p "$DESTINO"
install -m 700 "$ORIGEN"/*.sh "$ORIGEN"/*.py "$DESTINO"/
install -m 600 "$ORIGEN"/../staging.override.yaml "$DESTINO"/

# El camino de siempre (NOTAS-VPS.md, memoria del equipo) sigue funcionando.
cat >/home/facufr/residencia360/vps-deploy.sh <<'WRAP'
#!/usr/bin/env bash
# Reemplazado por infra/vps-compartido/bin/mis-nonos-deploy.sh (instalado en ~/bin/mis-nonos).
exec "$HOME/bin/mis-nonos/mis-nonos-deploy.sh" "$@"
WRAP
chmod 700 /home/facufr/residencia360/vps-deploy.sh

# Tareas programadas (hora del servidor: UTC).
tareas=(
  "*/10 * * * * /usr/bin/python3 $DESTINO/alertas-mis-nonos.py  # mis-nonos: errores, contenedores y latido"
  "0 7 1 * * $DESTINO/prueba-restauracion.sh >/dev/null 2>&1  # mis-nonos: restauración de prueba mensual"
)
actual="$(crontab -l 2>/dev/null || true)"
nuevo="$actual"
for tarea in "${tareas[@]}"; do
  marca="${tarea##*# }"
  grep -qF "# $marca" <<<"$actual" || nuevo="$nuevo"$'\n'"$tarea"
done
if [ "$nuevo" != "$actual" ]; then
  printf '%s\n' "$nuevo" | sed '/^$/d' | crontab -
  echo "Crontab actualizado."
fi
echo "Instalado en $DESTINO:"
ls -1 "$DESTINO"
