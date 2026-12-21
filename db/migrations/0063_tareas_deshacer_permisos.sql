-- Deshacer «hecha» (0062, docs/decisions/0038): la app toca solo las
-- columnas de la marca. Sigue sin DELETE: lo hecho no se borra, y quién lo
-- hizo, deshizo o volvió a marcar queda en la auditoría.
GRANT UPDATE (completed_by, completed_at, undone_at, undone_by) ON task_completions TO r360_app;
--> statement-breakpoint
-- Los únicos cambios posibles de una marca: de hecha a deshecha (sin tocar
-- quién la hizo ni cuándo) y de deshecha a hecha. Una política de RLS no
-- compara el antes y el después; sin esto, care.manage podría poner a su
-- nombre una marca vigente de otra persona.
CREATE FUNCTION app.check_task_completion_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.undone_at IS NULL AND NEW.undone_at IS NOT NULL
     AND NEW.completed_by = OLD.completed_by
     AND NEW.completed_at = OLD.completed_at THEN
    RETURN NEW;
  END IF;
  IF OLD.undone_at IS NOT NULL AND NEW.undone_at IS NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'una marca de tarea solo se deshace o se vuelve a marcar'
    USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER task_completions_change
  BEFORE UPDATE ON task_completions
  FOR EACH ROW EXECUTE FUNCTION app.check_task_completion_change();
