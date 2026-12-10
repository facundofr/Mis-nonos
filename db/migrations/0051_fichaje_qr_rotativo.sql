-- QR de fichaje que cambia (C7 del roadmap, docs/decisions/0030): cada sede
-- elige cómo se ficha. "printed" (QR fijo impreso, el de siempre) queda por
-- defecto, así nada cambia hasta que Administración elija "rotating" (QR en
-- una pantalla de la entrada que cambia cada 30 s). La pantalla lee el modo
-- con la función de 0052. El GRANT UPDATE de sites (0002) ya cubre la columna.
ALTER TABLE "sites" ADD COLUMN "attendance_qr_mode" text DEFAULT 'printed' NOT NULL;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_attendance_qr_mode_check" CHECK ("sites"."attendance_qr_mode" in ('printed', 'rotating'));