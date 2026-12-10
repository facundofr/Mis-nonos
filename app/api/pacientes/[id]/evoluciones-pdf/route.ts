import { z } from "zod";

import { prepareMonthlyEvolutions } from "@/features/care/evolutions-export";
import { renderMonthlyEvolutions } from "@/features/care/evolutions-pdf";
import { getPermissions } from "@/lib/auth/authorization";
import { requireAppContext } from "@/lib/auth/session";
import { getDb } from "@/lib/db";

/**
 * PDF del mes con las evoluciones de un paciente (D12 del roadmap):
 * `?mes=AAAA-MM`. Solo Master y Administración (care.export); cada descarga
 * queda en la auditoría con el mes (features/care/evolutions-export.ts).
 */
export async function GET(
  request: Request,
  { params }: RouteContext<"/api/pacientes/[id]/evoluciones-pdf">,
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("No encontrado", { status: 404 });

  const context = await requireAppContext();
  const result = await prepareMonthlyEvolutions(
    getDb(),
    context.tenant,
    await getPermissions(context),
    { residentId: id, month: new URL(request.url).searchParams.get("mes") },
  );
  if (!result.ok) return new Response(result.message, { status: result.status });

  const pdf = await renderMonthlyEvolutions({
    report: result.report,
    generatedAt: new Date(),
    generatedBy: context.user.name,
  });
  // El nombre del archivo lleva solo el mes, no el nombre del paciente.
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="evoluciones-${result.report.month}.pdf"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
