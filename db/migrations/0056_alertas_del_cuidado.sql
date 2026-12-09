-- Alertas por reglas, sin IA (A4 del roadmap, docs/decisions/0034): baja de
-- peso, emergencias repetidas y controles fuera de rango. Las crea solo el
-- worker (withSystemTenant, sin persona) a partir de los eventos de dominio;
-- las ven y las marcan como revisadas Master y Administración (care.manage).
-- La clave única (residencia, paciente, regla, ventana) impide duplicarlas.
-- Los GRANT van en 0057.
CREATE TABLE "care_alerts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"resident_id" uuid NOT NULL,
	"rule" text NOT NULL,
	"window_key" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"detail" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolution_note" text,
	CONSTRAINT "care_alerts_window_unique" UNIQUE("organization_id","resident_id","rule","window_key"),
	CONSTRAINT "care_alerts_rule_check" CHECK ("care_alerts"."rule" in ('weight_loss', 'repeated_emergencies', 'vital_out_of_range')),
	CONSTRAINT "care_alerts_source_check" CHECK ("care_alerts"."source_type" in ('vital_sign', 'emergency')),
	CONSTRAINT "care_alerts_window_check" CHECK ("care_alerts"."window_key" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "care_alerts_resolved_check" CHECK (("care_alerts"."resolved_at" is null) = ("care_alerts"."resolved_by" is null)
        and ("care_alerts"."resolution_note" is null or ("care_alerts"."resolved_at" is not null and length("care_alerts"."resolution_note") <= 200)))
);
--> statement-breakpoint
ALTER TABLE "care_alerts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "care_alerts" ADD CONSTRAINT "care_alerts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_alerts" ADD CONSTRAINT "care_alerts_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_alerts" ADD CONSTRAINT "care_alerts_site_organization_fk" FOREIGN KEY ("site_id","organization_id") REFERENCES "public"."sites"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_alerts" ADD CONSTRAINT "care_alerts_resident_organization_fk" FOREIGN KEY ("resident_id","organization_id") REFERENCES "public"."residents"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "care_alerts_open_idx" ON "care_alerts" USING btree ("site_id","created_at") WHERE "care_alerts"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "care_alerts_resident_idx" ON "care_alerts" USING btree ("resident_id","rule","window_key");--> statement-breakpoint
CREATE POLICY "care_alerts_select" ON "care_alerts" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage'))));--> statement-breakpoint
CREATE POLICY "care_alerts_insert" ON "care_alerts" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and (select app.current_user_id()) is null);--> statement-breakpoint
CREATE POLICY "care_alerts_update" ON "care_alerts" AS PERMISSIVE FOR UPDATE TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage')))) WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage'))));