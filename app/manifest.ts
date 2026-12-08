import type { MetadataRoute } from "next";

import { BRAND } from "@/lib/brand";

/**
 * App instalable (F4 de la auditoría): «Agregar a pantalla de inicio» en el
 * teléfono abre Mis Nonos a pantalla completa, sin la barra del navegador.
 * No hay service worker: nada de los pacientes queda guardado en el
 * teléfono (los equipos pueden ser compartidos).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.appName,
    short_name: BRAND.appName,
    description: "Residentes, emergencias y evoluciones en un solo lugar.",
    lang: "es-AR",
    start_url: "/inicio",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
