import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { renderSVG } from "uqr";

import { LogoMark } from "@/components/brand/logo-mark";
import { findKioskSite } from "@/features/attendance/kiosk";
import { getAttendanceQrKey } from "@/features/attendance/qr-key";
import {
  ROTATING_CODE_MAX_AGE_MS,
  ROTATING_CODE_REFRESH_MS,
  signRotatingCode,
} from "@/features/attendance/rotating-code";
import { TOKEN_PATTERN } from "@/features/attendance/rules";
import { BRAND } from "@/lib/brand";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";

import { KioskClock } from "./kiosk-clock";
import { RotatingQr } from "./rotating-qr";

export const metadata: Metadata = {
  title: "Fichaje",
  robots: { index: false, follow: false },
};

/**
 * QR de fichaje en una pantalla fija de la entrada (docs/decisions/0020).
 * No necesita sesión, así la pantalla no se cierra sola. El enlace lo da
 * Fichaje, solo a Administración.
 * - Con el QR impreso, muestra el mismo QR que el impreso.
 * - Con el QR que cambia (0030), muestra un código firmado que cambia cada
 *   30 s y vale 60 s: pide uno nuevo al servidor solo.
 * Si se cambia el código, hay que abrir el enlace nuevo en la pantalla.
 */
export default async function KioskPage({ params }: PageProps<"/pantalla/[token]">) {
  const { token } = await params;
  if (!TOKEN_PATTERN.test(token)) notFound();
  const kiosk = await findKioskSite(getDb(), token);

  if (!kiosk) {
    return (
      <KioskFrame>
        <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
          Este enlace de la pantalla ya no vale
        </h1>
        <p className="max-w-2xl text-xl text-[#4b5754]">
          Administración cambió el código del QR. Abrí en esta pantalla el enlace nuevo, desde
          Fichaje › Mostrar el QR en una pantalla.
        </p>
      </KioskFrame>
    );
  }

  const rotating = kiosk.qrMode === "rotating";
  const code = rotating
    ? signRotatingCode({
        key: getAttendanceQrKey(),
        organizationId: kiosk.organizationId,
        siteId: kiosk.siteId,
        token,
        now: new Date(),
      })
    : token;
  const svg = renderSVG(new URL(`/fichar/${code}`, env.APP_URL).href, { border: 2 });
  const qr = (
    // eslint-disable-next-line @next/next/no-img-element -- SVG generado en el servidor
    <img
      src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
      alt="Código QR de fichaje"
      className="aspect-square w-[min(70vw,50vh)]"
    />
  );

  return (
    <KioskFrame>
      <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
        Escaneá para registrar tu entrada o tu salida
      </h1>
      {rotating ? (
        <RotatingQr
          key={code}
          refreshMs={ROTATING_CODE_REFRESH_MS}
          staleAfterMs={ROTATING_CODE_MAX_AGE_MS - 5_000}
        >
          {qr}
        </RotatingQr>
      ) : (
        qr
      )}
      <p className="text-xl text-[#4b5754]">
        {rotating
          ? "El código cambia cada 30 segundos: abrí la cámara del teléfono, apuntá al código y tocá el enlace enseguida. Al irte, escanealo de nuevo."
          : "Abrí la cámara del teléfono, apuntá al código y tocá el enlace. Al irte, escanealo de nuevo."}
      </p>
      <KioskClock />
    </KioskFrame>
  );
}

function KioskFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-white p-6 text-center text-[#16201e]">
      <div className="flex items-center gap-3">
        <LogoMark className="size-12 rounded-[13px]" />
        <span className="text-3xl font-semibold tracking-tight">{BRAND.appName}</span>
      </div>
      {children}
    </main>
  );
}
