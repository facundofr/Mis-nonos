# Registro de restauraciones de prueba

Una por mes, automática (`prueba-restauracion.sh`, el día 1), más las que se hagan a mano (restauracion.md). Requisito antes de cargar datos
reales (F1-PROD-02).

| Fecha      | Copia usada                                                                | Tiempo total | Resultado                                                                                              | Problemas y cambios                                              |
| ---------- | -------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| 07/12/2026 | Copia diaria del host (pg_dump)                                            | —            | OK, a mano                                                                                             | Primera prueba; restauración manual en un contenedor descartable |
| 08/12/2026 | Copia manual previa al roadmap (`~/backups/manual/2026-12-08-pre-roadmap`) | 18 s         | OK: 35 tablas, 243 filas, 43 migraciones, misma cantidad que producción; la app respondió `/api/ready` | Primera corrida de `prueba-restauracion.sh` (decisión 0027)      |
