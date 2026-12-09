import { MonitorSmartphone } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { renderSVG } from "uqr";

import { buttonClassName } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth/authorization";
import { env } from "@/lib/env";
import { getSiteContext } from "@/lib/site/server";

import { PrintButton, QrModeForm, RotateTokenButton } from "./attendance-qr-actions";

export const metadata: Metadata = { title: "Asistencia con QR" };

/**
 * QR de asistencia (docs/decisions/0020): se imprime y se pega en la
 * entrada. Cada persona lo escanea con la cámara de su teléfono. O, si la
 * residencia lo elige (0030), una pantalla de la entrada muestra un QR que
 * cambia cada 30 s y el impreso deja de servir.
 */
export default async function AttendanceQrPage() {
  const context = await requirePermission("settings.manage");
  const { site } = await getSiteContext(context);
  const rotating = site.attendanceQrMode === "rotating";
  const kioskHref = `/pantalla/${site.attendanceToken}` as Route;

  return (
    <div className="flex flex-col gap-5">
      <div className="print:hidden">
        <PageHeader
          title="Asistencia con QR"
          description={
            rotating
              ? "Una pantalla en la entrada muestra un QR que cambia cada 30 segundos. Cada persona lo escanea con la cámara de su teléfono al llegar y al irse: queda la hora exacta."
              : "Imprimí este QR y pegalo en la entrada. Cada persona lo escanea con la cámara de su teléfono al llegar y al irse: queda la hora exacta."
          }
          back={{ href: "/configuracion", label: "Configuración" }}
        />
      </div>

      {rotating ? (
        <Card className="print:hidden">
          <CardHeader
            title="QR en la pantalla de la entrada"
            description="Abrí este enlace en la tablet o pantalla de la entrada y dejala encendida. No hace falta entrar con un usuario: el QR cambia solo cada 30 segundos."
          />
          <div className="p-5">
            <Link href={kioskHref} target="_blank" className={buttonClassName({ size: "md" })}>
              <MonitorSmartphone aria-hidden="true" className="size-5" />
              Abrir la pantalla del QR
            </Link>
          </div>
        </Card>
      ) : (
        <PrintableQr siteName={site.name} token={site.attendanceToken} kioskHref={kioskHref} />
      )}

      <div className="flex flex-col gap-4 print:hidden">
        <Card>
          <CardHeader
            title="Cómo se ficha"
            description="Con el QR impreso alcanza para empezar. Si alguien registra desde otro lado con una foto del QR, pasá al QR que cambia."
          />
          <QrModeForm mode={rotating ? "rotating" : "printed"} />
        </Card>
        <Card>
          <CardHeader
            title="¿Se filtró el QR?"
            description={
              rotating
                ? "Si alguien tiene el enlace de la pantalla, cambiá el código: la pantalla deja de mostrar el QR y hay que abrir ahí el enlace nuevo."
                : "Si alguien le sacó una foto para registrar desde otro lado, cambiá el código. El QR impreso deja de funcionar y hay que pegar el nuevo."
            }
          />
          <div className="p-5">
            <RotateTokenButton rotating={rotating} />
          </div>
        </Card>
      </div>
    </div>
  );
}

/** El QR fijo, para imprimir y pegar en la entrada (o mostrar en una pantalla). */
function PrintableQr({
  siteName,
  token,
  kioskHref,
}: {
  siteName: string;
  token: string;
  kioskHref: Route;
}) {
  const link = new URL(`/fichar/${token}`, env.APP_URL).href;
  const svg = renderSVG(link, { border: 2 });
  return (
    <>
      <section
        aria-label="QR para imprimir"
        className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 rounded-[18px] border bg-white p-6 text-center text-[#16201e] print:max-w-none print:border-2 print:p-10"
      >
        <p className="text-sm font-medium tracking-wide text-[#863a2a] uppercase">{siteName}</p>
        <h2 className="text-2xl font-semibold tracking-tight print:text-4xl">
          Registrá tu entrada y salida
        </h2>
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG generado en el servidor */}
        <img
          src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
          alt="Código QR de asistencia"
          className="size-64 print:size-[12cm]"
        />
        <p className="text-sm leading-relaxed print:text-xl">
          Abrí la cámara del teléfono, apuntá al código y tocá el enlace. Entrá con tu usuario de
          Mis Nonos.
        </p>
      </section>
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <PrintButton />
        <Link href={kioskHref} target="_blank" className={buttonClassName({ variant: "outline" })}>
          <MonitorSmartphone aria-hidden="true" className="size-5" />
          Mostrar en una pantalla
        </Link>
      </div>
    </>
  );
}
