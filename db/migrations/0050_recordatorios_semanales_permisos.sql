-- Recordatorios semanales (0049, D13 del roadmap): permisos.
-- El worker hace el trabajo de cada residencia con el rol de la app y
-- withSystemTenant (como los avisos de 0015/0017), así que el GRANT es para
-- r360_app; las políticas de 0049 solo dejan leer y escribir sin persona
-- (current_user_id nulo), en la residencia de la transacción. Sin DELETE: los
-- recordatorios quedan como registro de a quién se avisó. r360_worker no lee
-- esta tabla: recorre las residencias con app.organizations_with_module (0031).
GRANT SELECT, INSERT ON weekly_reminders TO r360_app;
--> statement-breakpoint
GRANT UPDATE (email_status, updated_at) ON weekly_reminders TO r360_app;
