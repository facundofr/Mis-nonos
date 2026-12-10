-- Equipo tratante (0058, B1 del roadmap): permisos de la app. Sin DELETE
-- (E6): quitar a alguien del equipo es darle de baja (ended_at, ended_by), y
-- el historial queda. No hace falta un permiso nuevo: lo arman quienes
-- gestionan el cuidado (care.manage) y lo ven quienes ven el cuidado
-- (care.read); las políticas de 0058 lo exigen también en la base.
GRANT SELECT, INSERT ON care_team TO r360_app;
--> statement-breakpoint
GRANT UPDATE (ended_at, ended_by) ON care_team TO r360_app;
