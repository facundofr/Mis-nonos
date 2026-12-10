-- Signos vitales y controles (0054, B2 del roadmap, docs/decisions/0033):
-- permisos de la app y permisos nuevos de la matriz.
-- Sin DELETE (E6): un control con un error se anula (voided_*), no se borra.
-- El worker lee los controles con withSystemTenant (rol de la app, sin persona)
-- para las alertas (A4): las políticas de 0054 lo dejan.
GRANT SELECT, INSERT ON vital_signs TO r360_app;
--> statement-breakpoint
GRANT UPDATE (voided_at, voided_by, void_reason) ON vital_signs TO r360_app;
--> statement-breakpoint
-- Permisos nuevos, del módulo del cuidado: los mismos pares que
-- lib/auth/permissions.ts (la prueba unitaria compara los dos). Van con
-- care.read y care.record: Master, Administración y Profesional (Enfermería
-- es Profesional desde 0040). Asistente no carga nada (0021).
INSERT INTO permissions (key, module_key, description) VALUES
  ('vitals.read', 'care', 'Ver los signos vitales y controles'),
  ('vitals.record', 'care', 'Registrar y anular controles de signos vitales');
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, m.permission_key
FROM (VALUES
  ('vitals.read', 'master'), ('vitals.read', 'admin'), ('vitals.read', 'profesional'),
  ('vitals.record', 'master'), ('vitals.record', 'admin'), ('vitals.record', 'profesional')
) AS m(permission_key, role_key)
JOIN roles r ON r.key = m.role_key AND r.organization_id IS NULL;
