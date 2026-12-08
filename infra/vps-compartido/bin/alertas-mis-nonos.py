#!/usr/bin/env python3
"""Alertas de Mis Nonos (O2 de la auditoría), complemento de ~/bin/monitor-apps.py.

monitor-apps.py ya avisa si la app no responde. Este script avisa lo que ese no ve:
  1. errores en los logs de la app y del worker (nivel error o fatal de pino);
  2. contenedores de Mis Nonos que Docker marca como "unhealthy" o que no están corriendo;
  3. latido externo (opcional): si /api/ready responde 200, avisa a un servicio externo
     (healthchecks.io o similar). Si el VPS entero se cae, ese servicio te avisa a vos:
     es lo único que detecta la caída del servidor.

Los logs de la app ya salen sin datos de pacientes, emails ni tokens (lib/logger): el
aviso manda solo el mensaje fijo del código, el tipo de error y cuántas veces pasó.
Un mismo error se avisa una vez por hora como máximo.

Cron:   */10 * * * *  /usr/bin/python3 /home/facufr/bin/alertas-mis-nonos.py
Manual: alertas-mis-nonos.py --estado    muestra lo que avisaría, sin avisar
Latido: HEARTBEAT_URL=... en ~/residencia360-secrets/monitor.env (permiso 600)
Estado y log: ~/.local/state/alertas-mis-nonos/
"""
import argparse
import fcntl
import json
import os
import subprocess
import time
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timedelta, timezone

AR = timezone(timedelta(hours=-3))
DIR = os.path.expanduser("~/.local/state/alertas-mis-nonos")
TELEGRAM_ENV = os.path.expanduser("~/.hermes/profiles/coder/.env")
MONITOR_ENV = os.path.expanduser("~/residencia360-secrets/monitor.env")
CONTENEDORES = ["residencia360-app-1", "residencia360-worker-1", "residencia360-postgres-1"]
LOGS_DE = ["residencia360-app-1", "residencia360-worker-1"]
VENTANA = "11m"  # corre cada 10 minutos: un minuto de solapamiento
REPETIR_CADA = 3600
READY = "http://127.0.0.1:3400/api/ready"
NIVEL_ERROR = 50  # pino: 50 error, 60 fatal


def leer_env(ruta):
    env = {}
    try:
        for linea in open(ruta):
            k, sep, v = linea.strip().partition("=")
            if sep and not k.startswith("#"):
                env[k.strip()] = v.strip().strip("'\"")
    except OSError:
        pass
    return env


def log(texto):
    with open(os.path.join(DIR, "alertas.log"), "a") as f:
        f.write(f"{datetime.now(AR):%Y-%m-%d %H:%M} {texto}\n")


def enviar(texto):
    env = leer_env(TELEGRAM_ENV)
    token = env.get("TELEGRAM_BOT_TOKEN", "")
    chat = env.get("TELEGRAM_ALLOWED_USERS", "").split(",")[0].strip()
    if not token or not chat:
        log("sin TELEGRAM_BOT_TOKEN/TELEGRAM_ALLOWED_USERS: no pude avisar")
        return False
    silencio = 0 <= datetime.now(AR).hour < 8
    data = urllib.parse.urlencode({
        "chat_id": chat, "text": texto,
        "disable_notification": "true" if silencio else "false",
    }).encode()
    try:
        with urllib.request.urlopen(
            f"https://api.telegram.org/bot{token}/sendMessage", data=data, timeout=20
        ) as r:
            return r.status == 200
    except Exception as e:  # noqa: BLE001 — el aviso nunca corta el script
        log(f"no pude mandar el aviso: {type(e).__name__}")
        return False


def errores_en_logs():
    """Cuenta los errores por (contenedor, mensaje, tipo). Solo campos fijos del código."""
    conteo = Counter()
    for contenedor in LOGS_DE:
        try:
            salida = subprocess.run(
                ["docker", "logs", "--since", VENTANA, contenedor],
                capture_output=True, text=True, timeout=60,
            )
        except (OSError, subprocess.TimeoutExpired) as e:
            conteo[(contenedor, f"no se pudieron leer los logs ({type(e).__name__})", "")] += 1
            continue
        for linea in (salida.stdout + salida.stderr).splitlines():
            if not linea.startswith("{"):
                continue
            try:
                registro = json.loads(linea)
            except ValueError:
                continue
            if not isinstance(registro.get("level"), int) or registro["level"] < NIVEL_ERROR:
                continue
            mensaje = str(registro.get("msg", "sin mensaje"))[:120]
            err = registro.get("err") if isinstance(registro.get("err"), dict) else {}
            tipo = str(err.get("type", ""))[:60]
            conteo[(contenedor.replace("residencia360-", "").removesuffix("-1"), mensaje, tipo)] += 1
    return conteo


def contenedores_mal():
    problemas = []
    for contenedor in CONTENEDORES:
        try:
            salida = subprocess.run(
                ["docker", "inspect", contenedor, "--format",
                 "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}"],
                capture_output=True, text=True, timeout=30,
            )
        except (OSError, subprocess.TimeoutExpired):
            problemas.append(f"{contenedor}: no se pudo consultar")
            continue
        estado = salida.stdout.strip() if salida.returncode == 0 else "no existe"
        if estado not in ("running healthy", "running"):
            problemas.append(f"{contenedor}: {estado}")
    return problemas


def ready_ok():
    try:
        with urllib.request.urlopen(READY, timeout=10) as r:
            return r.status == 200
    except Exception:  # noqa: BLE001
        return False


def latido(ok):
    url = leer_env(MONITOR_ENV).get("HEARTBEAT_URL", "")
    if not url.startswith("https://"):
        return
    destino = url if ok else url.rstrip("/") + "/fail"
    try:
        urllib.request.urlopen(destino, timeout=10).close()
    except Exception as e:  # noqa: BLE001
        log(f"no pude mandar el latido: {type(e).__name__}")


def main():
    ap = argparse.ArgumentParser(description="Alertas de Mis Nonos")
    ap.add_argument("--estado", action="store_true", help="mostrar lo que avisaría, sin avisar")
    args = ap.parse_args()
    os.makedirs(DIR, mode=0o700, exist_ok=True)

    conteo = errores_en_logs()
    problemas = contenedores_mal()
    ok = ready_ok()

    if args.estado:
        print("ready:", "ok" if ok else "ERROR")
        print("contenedores:", "ok" if not problemas else "; ".join(problemas))
        for (cont, msg, tipo), n in conteo.most_common():
            print(f"{cont}: {msg} {tipo} x{n}")
        return

    lock = open(os.path.join(DIR, "lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return
    latido(ok)

    ruta = os.path.join(DIR, "estado.json")
    try:
        estado = json.load(open(ruta))
    except (OSError, ValueError):
        estado = {}
    ahora = time.time()
    nuevos = []
    for (cont, msg, tipo), n in conteo.most_common():
        clave = f"{cont}|{msg}|{tipo}"
        if ahora - estado.get(clave, 0) >= REPETIR_CADA:
            nuevos.append(f"• {cont}: {msg}{f' ({tipo})' if tipo else ''} ×{n}")
            estado[clave] = ahora
    for problema in problemas:
        clave = f"contenedor|{problema}"
        if ahora - estado.get(clave, 0) >= REPETIR_CADA:
            nuevos.append(f"• {problema}")
            estado[clave] = ahora

    if nuevos:
        texto = "⚠️ Mis Nonos: errores en los últimos 10 minutos\n" + "\n".join(nuevos[:15])
        if len(nuevos) > 15:
            texto += f"\n… y {len(nuevos) - 15} más"
        texto += "\nVer: docker logs --since 15m residencia360-app-1"
        log(texto.replace("\n", " | "))
        enviar(texto)

    # Olvida lo avisado hace más de un día.
    estado = {k: v for k, v in estado.items() if ahora - v < 86400}
    tmp = ruta + ".tmp"
    with open(tmp, "w") as f:
        json.dump(estado, f, ensure_ascii=False, indent=1)
    os.replace(tmp, ruta)


if __name__ == "__main__":
    main()
