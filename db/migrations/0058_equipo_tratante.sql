-- Equipo tratante (B1 del roadmap, docs/decisions/0035): qué Profesionales
-- (cuentas con especialidad) atienden a cada paciente. Lo arman Master y
-- Administración (care.manage) y lo ve quien ve el cuidado (care.read). Una
-- asignación vigente por paciente y profesional; se da de baja, no se borra.
-- Los GRANT van en 0059.
CREATE TABLE "care_team" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"resident_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"specialty_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	CONSTRAINT "care_team_ended_check" CHECK (("care_team"."ended_at" is null) = ("care_team"."ended_by" is null))
);
--> statement-breakpoint
ALTER TABLE "care_team" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_ended_by_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_site_organization_fk" FOREIGN KEY ("site_id","organization_id") REFERENCES "public"."sites"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_resident_organization_fk" FOREIGN KEY ("resident_id","organization_id") REFERENCES "public"."residents"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_team" ADD CONSTRAINT "care_team_specialty_organization_fk" FOREIGN KEY ("specialty_id","organization_id") REFERENCES "public"."specialties"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "care_team_active_unique" ON "care_team" USING btree ("resident_id","user_id") WHERE "care_team"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "care_team_user_active_idx" ON "care_team" USING btree ("user_id","resident_id") WHERE "care_team"."ended_at" is null;--> statement-breakpoint
CREATE POLICY "care_team_select" ON "care_team" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.read'))));--> statement-breakpoint
CREATE POLICY "care_team_insert" ON "care_team" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage'))));--> statement-breakpoint
CREATE POLICY "care_team_update" ON "care_team" AS PERMISSIVE FOR UPDATE TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage')))) WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage'))));