-- Alertas del cuidado (0056, A4 del roadmap): permisos de la app. Sin DELETE
-- (E6): una alerta revisada queda, con quién y cuándo. El worker las crea con
-- el rol de la app y withSystemTenant (como los avisos, 0015/0017); r360_worker
-- no las lee. No hace falta un permiso nuevo: las reciben y las revisan
-- quienes gestionan el cuidado (care.manage, Master y Administración), y las
-- políticas de 0056 lo exigen también en la base.
GRANT SELECT, INSERT ON care_alerts TO r360_app;
--> statement-breakpoint
GRANT UPDATE (resolved_at, resolved_by, resolution_note) ON care_alerts TO r360_app;
