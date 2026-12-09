"use client";

import { WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

/**
 * QR que cambia (docs/decisions/0030): pide uno nuevo al servidor cada 30 s.
 * Si se corta la conexión, al minuto el código ya no vale: en lugar de un
 * QR que no anda, avisa que está esperando la conexión. El padre lo monta
 * con `key` = código, así que cada código nuevo vuelve a contar desde cero.
 */
export function RotatingQr({
  refreshMs,
  staleAfterMs,
  children,
}: {
  refreshMs: number;
  /** Después de este tiempo sin un código nuevo, el de la pantalla ya no sirve. */
  staleAfterMs: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const refresh = setInterval(() => router.refresh(), refreshMs);
    const expire = setTimeout(() => setStale(true), staleAfterMs);
    return () => {
      clearInterval(refresh);
      clearTimeout(expire);
    };
  }, [router, refreshMs, staleAfterMs]);

  if (stale) {
    return (
      <div
        role="status"
        className="flex aspect-square w-[min(70vw,50vh)] flex-col items-center justify-center gap-4 rounded-[18px] border-2 border-dashed border-[#dfe6e3] p-6 text-[#4b5754]"
      >
        <WifiOff aria-hidden="true" className="size-12" />
        <p className="text-2xl font-semibold text-[#16201e]">Sin conexión</p>
        <p className="text-lg">El QR vuelve solo cuando se recupere la conexión.</p>
      </div>
    );
  }
  return <>{children}</>;
}
