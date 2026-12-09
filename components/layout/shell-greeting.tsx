"use client";

import { usePathname } from "next/navigation";

/**
 * Saludo del encabezado: neutro ("Hola, Sofía", no "Bienvenido") y sin
 * repetir el de Inicio, que ya dice "Buenos días, Sofía": ahí muestra el
 * nombre completo, como una cuenta (auditoría, U2).
 */
export function ShellGreeting({ userName }: { userName: string }) {
  const pathname = usePathname();
  const firstName = userName.trim().split(/\s+/)[0] || userName;
  return pathname === "/inicio" ? userName : `Hola, ${firstName}`;
}
