-- Limpieza de eventos de dominio ya procesados (B6 y D4 de la auditoría,
-- docs/decisions/0028). domain_events es la bandeja de salida hacia el worker:
-- una vez procesado, el evento no tiene más uso y la tabla crecía sin límite.
-- La auditoría (audit_events) NO se toca: su retención depende del criterio
-- legal sobre historia clínica.
--
-- Como en 0025: borra una función de la base que solo puede ejecutar el rol
-- del worker. La app sigue sin DELETE.
CREATE OR REPLACE FUNCTION app.purge_processed_domain_events(p_days integer)
RETURNS integer
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH deleted AS (
    DELETE FROM public.domain_events e
    WHERE e.processed_at IS NOT NULL
      AND e.processed_at < now() - make_interval(days => greatest(p_days, 30))
    RETURNING 1
  )
  SELECT count(*)::integer FROM deleted
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.purge_processed_domain_events(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.purge_processed_domain_events(integer) TO r360_worker;
