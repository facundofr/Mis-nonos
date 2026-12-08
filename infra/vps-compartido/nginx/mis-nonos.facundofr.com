# Mis Nonos — sitio de nginx del VPS compartido (S1 de la auditoría).
# Reemplaza al generado por expose-dashboard.sh el 2026-11-02, que era una
# plantilla genérica (512 MB por pedido, timeouts de 1 hora, sin límites y con
# las URL completas en el log). Necesita mis-nonos-limites.conf en conf.d.
# Instalación y vuelta atrás: infra/vps-compartido/README.md, sección "nginx".

server {
    listen 80;
    listen [::]:80;
    server_name mis-nonos.facundofr.com;
    server_tokens off;
    access_log /var/log/nginx/mis-nonos.access.log misnonos;

    location /.well-known/acme-challenge/ { root /var/www/html; }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name mis-nonos.facundofr.com;

    # Las mantiene certbot (renovación automática del sistema).
    ssl_certificate     /etc/letsencrypt/live/mis-nonos.facundofr.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/mis-nonos.facundofr.com/privkey.pem;

    server_tokens off;
    access_log /var/log/nginx/mis-nonos.access.log misnonos;

    # La app acepta archivos de hasta 10 MB (legajo): 12 MB deja margen para el formulario.
    client_max_body_size 12m;
    client_body_timeout 30s;
    client_header_timeout 30s;

    limit_req zone=misnonos_general burst=100 nodelay;
    limit_req zone=misnonos_post burst=30 nodelay;
    limit_req_status 429;

    location / {
        proxy_pass http://127.0.0.1:3400;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        # La app toma la IP del último valor de X-Forwarded-For (lib/auth/client-ip.ts).
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_connect_timeout 10s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
        # Sin buffer de respuesta: las pantallas llegan por partes (streaming de React).
        proxy_buffering off;
    }
}
