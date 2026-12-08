-- Frases frecuentes por especialidad (0046, D14 del roadmap): permisos de la
-- app. Sin DELETE (E6): una frase que ya no se usa se desactiva. El worker no
-- las usa. No hace falta un permiso nuevo: las administra quien ya gestiona
-- las especialidades (care.manage, Master y Administración) y las políticas
-- RLS de 0046 lo exigen también en la base.
GRANT SELECT, INSERT ON evolution_snippets TO r360_app;
--> statement-breakpoint
GRANT UPDATE (text, position, active, updated_at) ON evolution_snippets TO r360_app;
