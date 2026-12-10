-- Deshacer «hecha» (0062, docs/decisions/0038): la app toca solo las
-- columnas de la marca. Sigue sin DELETE: lo hecho no se borra, y quién lo
-- hizo, deshizo o volvió a marcar queda en la auditoría.
GRANT UPDATE (completed_by, completed_at, undone_at, undone_by) ON task_completions TO r360_app;
