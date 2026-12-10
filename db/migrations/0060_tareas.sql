-- Tareas con responsable (B4 del roadmap, docs/decisions/0036): una tarea de
-- un paciente, con responsable (persona o rol), turno opcional y repetición
-- (una vez, diaria o semanal); cada vez que se hace queda en
-- task_completions con quién y cuándo. No se borran: se cancelan con motivo.
-- Los GRANT y los permisos nuevos (tasks.manage, tasks.complete) van en 0061.
CREATE TABLE "task_completions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"occurrence_on" date NOT NULL,
	"completed_by" uuid NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_completions_occurrence_unique" UNIQUE("task_id","occurrence_on")
);
--> statement-breakpoint
ALTER TABLE "task_completions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"resident_id" uuid NOT NULL,
	"title" text NOT NULL,
	"notes" text,
	"recurrence" text NOT NULL,
	"starts_on" date NOT NULL,
	"shift_id" uuid,
	"assignee_user_id" uuid,
	"assignee_role_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"client_request_id" uuid,
	CONSTRAINT "tasks_id_organization_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "tasks_recurrence_check" CHECK ("tasks"."recurrence" in ('once', 'daily', 'weekly')),
	CONSTRAINT "tasks_title_check" CHECK (length(btrim("tasks"."title")) between 1 and 120),
	CONSTRAINT "tasks_notes_check" CHECK ("tasks"."notes" is null or length("tasks"."notes") <= 500),
	CONSTRAINT "tasks_assignee_check" CHECK (("tasks"."assignee_user_id" is null) <> ("tasks"."assignee_role_id" is null)),
	CONSTRAINT "tasks_cancel_check" CHECK (("tasks"."cancelled_at" is null) = ("tasks"."cancelled_by" is null)
        and ("tasks"."cancelled_at" is null) = ("tasks"."cancel_reason" is null)
        and ("tasks"."cancel_reason" is null or length(btrim("tasks"."cancel_reason")) between 1 and 200))
);
--> statement-breakpoint
ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_task_organization_fk" FOREIGN KEY ("task_id","organization_id") REFERENCES "public"."tasks"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_role_id_roles_id_fk" FOREIGN KEY ("assignee_role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_site_organization_fk" FOREIGN KEY ("site_id","organization_id") REFERENCES "public"."sites"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_resident_organization_fk" FOREIGN KEY ("resident_id","organization_id") REFERENCES "public"."residents"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_shift_organization_fk" FOREIGN KEY ("shift_id","organization_id") REFERENCES "public"."shifts"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_client_request_unique" ON "tasks" USING btree ("organization_id","client_request_id") WHERE "tasks"."client_request_id" is not null;--> statement-breakpoint
CREATE INDEX "tasks_resident_idx" ON "tasks" USING btree ("resident_id","created_at");--> statement-breakpoint
CREATE INDEX "tasks_open_site_idx" ON "tasks" USING btree ("site_id","starts_on") WHERE "tasks"."cancelled_at" is null;--> statement-breakpoint
CREATE POLICY "task_completions_select" ON "task_completions" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('tasks.complete'))));--> statement-breakpoint
CREATE POLICY "task_completions_insert" ON "task_completions" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('tasks.complete'))));--> statement-breakpoint
CREATE POLICY "tasks_select" ON "tasks" AS PERMISSIVE FOR SELECT TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('tasks.complete'))));--> statement-breakpoint
CREATE POLICY "tasks_insert" ON "tasks" AS PERMISSIVE FOR INSERT TO "r360_app" WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('tasks.manage'))));--> statement-breakpoint
CREATE POLICY "tasks_update" ON "tasks" AS PERMISSIVE FOR UPDATE TO "r360_app" USING (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('tasks.manage')))) WITH CHECK (organization_id = (select app.current_org_id()) and ((select app.current_user_id()) is null or (select app.current_user_can('tasks.manage'))));