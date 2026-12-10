-- Pantalla fija del fichaje (/pantalla/<código>, docs/decisions/0020 y 0030):
-- no tiene sesión, así que no puede leer sites. Esta función le dice, por el
-- código del enlace, de qué sede es y cómo se ficha (QR impreso o QR que
-- cambia). Con eso la pantalla firma el código que cambia cada 30 s.
-- Solo responde si la sede y la residencia siguen activas, y no devuelve el
-- nombre ni otros datos. La ejecuta solo r360_public, que la app asume con
-- SET LOCAL ROLE en esa transacción (como el formulario público, 0033).
CREATE OR REPLACE FUNCTION app.attendance_kiosk_site(p_token text)
RETURNS TABLE (
  organization_id uuid,
  site_id uuid,
  qr_mode text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.organization_id, s.id, s.attendance_qr_mode
  FROM public.sites s
  JOIN public.organizations o ON o.id = s.organization_id
  WHERE s.attendance_token = p_token
    AND s.status = 'active'
    AND o.status = 'active'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.attendance_kiosk_site(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.attendance_kiosk_site(text) TO r360_public;
