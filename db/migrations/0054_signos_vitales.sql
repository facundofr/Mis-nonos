-- Signos vitales y controles (B2 del roadmap, docs/decisions/0033): una fila
-- por toma, con las medidas que se tomaron (al menos una). No se corrigen: se
-- anulan con motivo, como las atenciones. Los límites de carga atajan errores
-- de tipeo; los rangos de referencia están en el código. Datos de salud: la
-- base exige vitals.read para leer y vitals.record para escribir. Los GRANT y
-- los permisos nuevos van en 0055.
CREATE TABLE "vital_signs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"resident_id" uuid NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"weight_kg" numeric(5, 1),
	"systolic" integer,
	"diastolic" integer,
	"heart_rate" integer,
	"temperature_c" numeric(3, 1),
	"spo2" integer,
	"glucose_mg_dl" integer,
	"notes" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"client_request_id" uuid,
	CONSTRAINT "vital_signs_id_organization_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "vital_signs_some_value_check" CHECK (num_nonnulls("vital_signs"."weight_kg", "vital_signs"."systolic", "vital_signs"."diastolic", "vital_signs"."heart_rate", "vital_signs"."temperature_c", "vital_signs"."spo2", "vital_signs"."glucose_mg_dl") > 0),
	CONSTRAINT "vital_signs_pressure_check" CHECK (("vital_signs"."systolic" is null) = ("vital_signs"."diastolic" is null) and ("vital_signs"."systolic" is null or "vital_signs"."systolic" > "vital_signs"."diastolic")),
	CONSTRAINT "vital_signs_limits_check" CHECK (("vital_signs"."weight_kg" is null or "vital_signs"."weight_kg" between 20 and 250) and ("vital_signs"."systolic" is null or "vital_signs"."systolic" between 50 and 300)
        and ("vital_signs"."diastolic" is null or "vital_signs"."diastolic" between 20 and 200) and ("vital_signs"."heart_rate" is null or "vital_signs"."heart_rate" between 20 and 250)
        and ("vital_signs"."temperature_c" is null or "vital_signs"."temperature_c" between 30 and 45) and ("vital_signs"."spo2" is null or "vital_signs"."spo2" between 50 and 100)
        and ("vital_signs"."glucose_mg_dl" is null or "vital_signs"."glucose_mg_dl" between 20 and 800)),
	CONSTRAINT "vital_signs_notes_check" CHECK ("vital_signs"."notes" is null or length("vital_signs"."notes") <= 200),
	CONSTRAINT "vital_signs_void_check" CHECK (("vital_signs"."voided_at" is null and "vital_signs"."voided_by" is null and "vital_signs"."void_reason" is null)
        or ("vital_signs"."voided_at" is not null and "vital_signs"."voided_by" is not null and length(trim("vital_signs"."void_reason")) between 1 and 200))
);
--> statement-breakpoint
ALTER TABLE "vital_signs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_site_organization_fk" FOREIGN KEY ("site_id","organization_id") REFERENCES "public"."sites"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_resident_organization_fk" FOREIGN KEY ("resident_id","organization_id") REFERENCES "public"."residents"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vital_signs_client_request_unique" ON "vital_signs" USING btree ("organization_id","client_request_id") WHERE "vital_signs"."client_request_id" is not null;--> statement-breakpoint
CREATE INDEX "vital_signs_resident_measured_idx" ON "vital_signs" USING btree ("resident_id","measured_at");--> statement-breakpoint
CREATE INDEX "vital_signs_site_measured_idx" ON "vital_signs" USING btree ("site_id","measured_at");--> statement-breakpoint
CREATE POLICY "vital_signs_select" ON "vital_signs" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('vitals.read'))));--> statement-breakpoint
CREATE POLICY "vital_signs_insert" ON "vital_signs" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('vitals.record'))));--> statement-breakpoint
CREATE POLICY "vital_signs_update" ON "vital_signs" AS PERMISSIVE FOR UPDATE TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('vitals.record')))) WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('vitals.record'))));