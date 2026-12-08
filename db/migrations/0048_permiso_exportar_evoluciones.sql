-- PDF mensual de evoluciones de un paciente (D12 del roadmap): permiso nuevo
-- care.export, solo para Master y Administración. Sirve para las auditorías
-- de PAMI (docs/decisions/0026, "Fuera de esta etapa"). Es el mismo par que
-- lib/auth/permissions.ts; la prueba unitaria compara los dos.
-- La lectura de las evoluciones sigue exigiendo care.read en la base
-- (políticas de care_encounters); care.export lo verifica can() en la ruta.
INSERT INTO permissions (key, module_key, description) VALUES
  ('care.export', 'care', 'Descargar el PDF del mes con las evoluciones de un paciente');
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, m.permission_key
FROM (VALUES
  ('care.export', 'master'), ('care.export', 'admin')
) AS m(permission_key, role_key)
JOIN roles r ON r.key = m.role_key AND r.organization_id IS NULL;
