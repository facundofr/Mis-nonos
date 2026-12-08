# Volver atrás un despliegue (VPS compartido)

Se usa si después de un despliegue la app no anda bien. Ver también
`despliegue.md` y la decisión 0027.

## 1. Volver a la versión anterior de la app

Las migraciones solo agregan (tablas, columnas e índices nuevos), así que la
versión anterior de la app funciona con la base ya migrada. Es lo primero
que se prueba, y no pierde datos.

```sh
tail -5 /home/facufr/residencia360/deploys.log        # commits desplegados, el último abajo
docker images residencia360-app                       # imágenes que se conservan (las últimas 4)
bash /home/facufr/residencia360/vps-deploy.sh <commit-anterior> --sin-ci
```

`--sin-ci` evita esperar a la CI: ese commit ya estuvo en producción. La
imagen ya está en el servidor, así que no se compila nada. El script hace
igual una copia de la base antes de migrar (la migración no cambia nada,
porque las del commit anterior ya están aplicadas).

## 2. Si además hay datos dañados

Solo si un cambio escribió datos mal. Cada despliegue deja una copia previa
en `~/backups/deploy/residencia360-predeploy-<fecha>-<commit>.dump` (las 10
más nuevas), con sus roles.

1. Probar la copia antes de usarla:
   `~/bin/mis-nonos/prueba-restauracion.sh ~/backups/deploy` usa la más nueva.
   Para otra, copiarla sola a una carpeta y pasar esa carpeta.
2. Frenar la app y el worker. La base sigue andando:
   `docker stop residencia360-app-1 residencia360-worker-1`.
3. Seguir `restauracion.md`, "Restaurar desde un pg_dump": restaurar sobre una
   base nueva, comparar y recién ahí cambiar.

Todo lo cargado después de la copia se pierde. Hay que avisar a la residencia
antes y anotarlo en `registro-restauraciones.md`.

## 3. Si se rompe el despliegue mismo

- **La CI no está en verde:** el script no despliega. Arreglar y volver a
  correr, o usar `--sin-ci` solo para volver a un commit que ya estuvo en
  producción.
- **No baja la imagen de GHCR:** la compila en el servidor, más lento pero
  igual.
- **La app no queda sana en 5 minutos:** el script termina con error y
  muestra el comando para volver atrás (paso 1). Mientras tanto, mirar
  `docker logs --since 10m residencia360-app-1`.
