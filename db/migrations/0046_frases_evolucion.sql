-- Frases frecuentes por especialidad (D14 del roadmap): botones sobre el
-- texto de la evolución que suman una frase con un toque. Las arma quien
-- gestiona el cuidado (care.manage) en Configuración y las leen quienes
-- evolucionan (care.read). No se borran: se desactivan. Los GRANT van en 0047.
CREATE TABLE "evolution_snippets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"specialty_id" uuid NOT NULL,
	"text" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evolution_snippets_specialty_text_unique" UNIQUE("organization_id","specialty_id","text"),
	CONSTRAINT "evolution_snippets_text_check" CHECK (length(trim("evolution_snippets"."text")) between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "evolution_snippets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evolution_snippets" ADD CONSTRAINT "evolution_snippets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evolution_snippets" ADD CONSTRAINT "evolution_snippets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evolution_snippets" ADD CONSTRAINT "evolution_snippets_specialty_organization_fk" FOREIGN KEY ("specialty_id","organization_id") REFERENCES "public"."specialties"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evolution_snippets_specialty_idx" ON "evolution_snippets" USING btree ("specialty_id","position");--> statement-breakpoint
CREATE POLICY "evolution_snippets_select" ON "evolution_snippets" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.read'))));--> statement-breakpoint
CREATE POLICY "evolution_snippets_insert" ON "evolution_snippets" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage'))));--> statement-breakpoint
CREATE POLICY "evolution_snippets_update" ON "evolution_snippets" AS PERMISSIVE FOR UPDATE TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage')))) WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('care.manage'))));