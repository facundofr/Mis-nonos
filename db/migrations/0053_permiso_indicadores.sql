-- Indicadores del mes para la dirección (B5 del roadmap, docs/decisions/0031):
-- permiso nuevo reports.read, solo para Master y Administración. Es el mismo
-- par que lib/auth/permissions.ts; la prueba unitaria compara los dos.
-- No hay tablas nuevas: los números salen de las que ya existen, y la base
-- sigue exigiendo el permiso de cada una (care.read, emergencies.manage,
-- attendance.read) para leerlas. reports.read lo verifica can() en la pantalla.
INSERT INTO permissions (key, module_key, description) VALUES
  ('reports.read', 'core', 'Ver los indicadores del mes');
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, m.permission_key
FROM (VALUES
  ('reports.read', 'master'), ('reports.read', 'admin')
) AS m(permission_key, role_key)
JOIN roles r ON r.key = m.role_key AND r.organization_id IS NULL;
