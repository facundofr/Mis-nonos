-- Reintentos sin duplicados (B2 de la auditoría, docs/decisions/0028): id del
-- formulario e índice único parcial (las filas anteriores quedan en nulo).
ALTER TABLE "care_encounters" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
ALTER TABLE "emergencies" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "care_encounters_client_request_unique" ON "care_encounters" USING btree ("organization_id","client_request_id") WHERE "care_encounters"."client_request_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "emergencies_client_request_unique" ON "emergencies" USING btree ("organization_id","client_request_id") WHERE "emergencies"."client_request_id" is not null;