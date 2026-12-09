import { safeRedirectPath } from "@/lib/auth/identifiers";

/**
 * Redirección a una ruta de la app con `Location` relativa.
 *
 * En la imagen (Next.js standalone), `request.url` de un route handler trae
 * la dirección en la que escucha el servidor dentro del contenedor
 * (`http://0.0.0.0:3000`), no la pública: `new URL(ruta, request.url)` manda
 * al navegador a una dirección que no existe. Una `Location` relativa la
 * resuelve el navegador contra la dirección que tiene abierta. Solo acepta
 * rutas internas (ver safeRedirectPath): cualquier otra cosa va a `fallback`.
 */
export function localRedirect(path: unknown, fallback: string): Response {
  return new Response(null, {
    status: 307,
    headers: { Location: safeRedirectPath(path, fallback) },
  });
}
