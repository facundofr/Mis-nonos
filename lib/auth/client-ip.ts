/**
 * IP del cliente, para los límites de intentos.
 *
 * Se toma el **último** valor de X-Forwarded-For: lo agrega el proxy de
 * adelante (nginx con $proxy_add_x_forwarded_for, o Caddy) con la dirección
 * que realmente se conectó. Los valores anteriores los puede inventar el
 * cliente, así que usar el primero permitía saltear el límite cambiando ese
 * encabezado (B1 de la auditoría). Sin X-Forwarded-For se usa X-Real-IP, que
 * nginx fija con $remote_addr.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "local";
}
