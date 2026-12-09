-- Tareas (0060, B4 del roadmap, docs/decisions/0036): permisos de la app y
-- permisos nuevos de la matriz. Sin DELETE (E6): una tarea se cancela
-- (cancelled_*), y lo hecho queda en task_completions, que solo se agrega.
GRANT SELECT, INSERT ON tasks TO r360_app;
--> statement-breakpoint
GRANT UPDATE (cancelled_at, cancelled_by, cancel_reason) ON tasks TO r360_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON task_completions TO r360_app;
--> statement-breakpoint
-- Permisos nuevos, del módulo del cuidado: los mismos pares que
-- lib/auth/permissions.ts (la prueba unitaria compara los dos).
-- - tasks.manage (crear y cancelar) va con care.record: Master,
--   Administración y Profesional.
-- - tasks.complete (ver y marcar hechas) lo tienen todos los roles, también
--   Asistente: una tarea puede ser «del rol Asistente», y quien la hace tiene
--   que poder marcarla (0036 revisa lo dicho en 0021).
INSERT INTO permissions (key, module_key, description) VALUES
  ('tasks.manage', 'care', 'Crear y cancelar tareas de los pacientes'),
  ('tasks.complete', 'care', 'Ver las tareas de los pacientes y marcarlas hechas');
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, m.permission_key
FROM (VALUES
  ('tasks.manage', 'master'), ('tasks.manage', 'admin'), ('tasks.manage', 'profesional'),
  ('tasks.complete', 'master'), ('tasks.complete', 'admin'), ('tasks.complete', 'profesional'),
  ('tasks.complete', 'asistente')
) AS m(permission_key, role_key)
JOIN roles r ON r.key = m.role_key AND r.organization_id IS NULL;
