-- Recordatorios semanales de las evoluciones (D13 del roadmap): una fila por
-- persona, tipo ("round_pending" el jueves, "week_summary" el lunes) y semana.
-- La clave única hace idempotente al trabajo del worker: si se reintenta o
-- corre dos veces la misma semana, no repite el aviso ni el email. Solo la
-- usa el sistema (withSystemTenant, sin persona). Los GRANT van en 0050.
CREATE TABLE "weekly_reminders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"recipient_user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"week_start" date NOT NULL,
	"payload" jsonb NOT NULL,
	"email_status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weekly_reminders_recipient_week_unique" UNIQUE("organization_id","recipient_user_id","kind","week_start"),
	CONSTRAINT "weekly_reminders_kind_check" CHECK ("weekly_reminders"."kind" in ('round_pending', 'week_summary')),
	CONSTRAINT "weekly_reminders_email_status_check" CHECK ("weekly_reminders"."email_status" in ('pending', 'sent', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "weekly_reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "weekly_reminders" ADD CONSTRAINT "weekly_reminders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_reminders" ADD CONSTRAINT "weekly_reminders_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "weekly_reminders_select" ON "weekly_reminders" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and (select app.current_user_id()) is null);--> statement-breakpoint
CREATE POLICY "weekly_reminders_insert" ON "weekly_reminders" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and (select app.current_user_id()) is null);--> statement-breakpoint
CREATE POLICY "weekly_reminders_update" ON "weekly_reminders" AS PERMISSIVE FOR UPDATE TO "r360_app" USING (organization_id = (select app.current_org_id()) and (select app.current_user_id()) is null) WITH CHECK (organization_id = (select app.current_org_id()) and (select app.current_user_id()) is null);