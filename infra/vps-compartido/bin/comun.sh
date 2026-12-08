# Funciones comunes de los scripts del VPS compartido (se carga con "source").
# No contiene secretos: el token de Telegram se lee del .env del bot del VPS.

# Archivo con TELEGRAM_BOT_TOKEN y TELEGRAM_ALLOWED_USERS (el mismo que usa
# backup-diario.sh). Se puede cambiar con la variable AVISOS_ENV.
AVISOS_ENV="${AVISOS_ENV:-$HOME/.hermes/profiles/coder/.env}"

# Manda un mensaje por Telegram. Nunca corta el script si falla.
avisar() {
  local token chat
  token=$(grep -m1 '^TELEGRAM_BOT_TOKEN=' "$AVISOS_ENV" 2>/dev/null | cut -d= -f2- | tr -d "\"' \r")
  chat=$(grep -m1 '^TELEGRAM_ALLOWED_USERS=' "$AVISOS_ENV" 2>/dev/null | cut -d= -f2- | tr -d "\"' \r" | cut -d, -f1)
  if [ -z "$token" ] || [ -z "$chat" ]; then
    echo "avisar: sin token o chat de Telegram" >&2
    return 0
  fi
  curl -fsS -m 20 "https://api.telegram.org/bot${token}/sendMessage" \
    --data-urlencode "chat_id=${chat}" --data-urlencode "text=$1" >/dev/null \
    || echo "avisar: no se pudo mandar el mensaje" >&2
}

# Cadena aleatoria de 32 caracteres hexadecimales.
aleatorio() {
  head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n'
}

# Cantidad de filas por tabla del esquema public, una línea "tabla|filas".
# Solo conteos: nunca lee el contenido de las filas.
CONTEO_SQL="select table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE'
order by table_name"
