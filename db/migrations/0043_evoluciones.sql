-- Evoluciones de los profesionales (docs/decisions/0026):
-- - la especialidad de quien tiene el rol Profesional, en su membresía y en
--   la invitación (pasa a la membresía al aceptarla);
-- - observaciones e indicaciones de una atención hasta 4000 caracteres;
-- - app.find_invitation devuelve también la especialidad;
-- - "Acompañamiento terapéutico" en las residencias que ya existen.
-- Las columnas nuevas entran por los GRANT de tabla que ya tienen
-- organization_memberships e invitations (0002 y 0004).
ALTER TABLE "care_encounters" DROP CONSTRAINT "care_encounters_texts_check";--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "specialty_id" uuid;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "specialty_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_specialty_organization_fk" FOREIGN KEY ("specialty_id","organization_id") REFERENCES "public"."specialties"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_specialty_organization_fk" FOREIGN KEY ("specialty_id","organization_id") REFERENCES "public"."specialties"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_encounters" ADD CONSTRAINT "care_encounters_texts_check" CHECK (("care_encounters"."notes" is null or length("care_encounters"."notes") <= 4000)
        and ("care_encounters"."instructions" is null or length("care_encounters"."instructions") <= 4000));--> statement-breakpoint

DROP FUNCTION app.find_invitation(text);
--> statement-breakpoint
CREATE FUNCTION app.find_invitation(p_token_hash text)
RETURNS TABLE (
  id uuid,
  organization_id uuid,
  organization_name text,
  site_id uuid,
  email text,
  name text,
  role_id uuid,
  role_key text,
  role_name text,
  phone text,
  profession text,
  specialty_id uuid,
  license_number text,
  expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.id, i.organization_id, o.name, i.site_id, i.email::text, i.name,
         i.role_id, r.key, r.name, i.phone, i.profession, i.specialty_id, i.license_number,
         i.expires_at, i.accepted_at, i.revoked_at
  FROM public.invitations i
  JOIN public.organizations o ON o.id = i.organization_id
  JOIN public.roles r ON r.id = i.role_id
  WHERE i.token_hash = p_token_hash
    AND o.status = 'active'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.find_invitation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.find_invitation(text) TO r360_app;
--> statement-breakpoint

-- Especialidad nueva (lib/catalogs/defaults.ts, DEFAULT_SPECIALTIES), al final de la lista.
INSERT INTO specialties (organization_id, name, position)
SELECT o.id, 'Acompañamiento terapéutico',
       coalesce((SELECT max(s.position) FROM specialties s WHERE s.organization_id = o.id), 0) + 1
FROM organizations o
ON CONFLICT (organization_id, name) DO NOTHING;
