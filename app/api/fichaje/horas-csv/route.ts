import { prepareHoursCsv } from "@/features/attendance/hours-export";
import { getPermissions } from "@/lib/auth/authorization";
import { requireAppContext } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getSiteContext } from "@/lib/site/server";

/**
 * Horas del mes en CSV para Excel (B3 del roadmap): `?mes=AAAA-MM`. Solo
 * quien ve el historial de fichaje (attendance.read); cada descarga queda
 * en la auditoría (features/attendance/hours-export.ts).
 */
export async function GET(request: Request) {
  const context = await requireAppContext();
  const { site } = await getSiteContext(context);
  const result = await prepareHoursCsv(getDb(), context.tenant, await getPermissions(context), {
    siteId: site.id,
    month: new URL(request.url).searchParams.get("mes"),
  });
  if (!result.ok) return new Response(result.message, { status: result.status });

  return new Response(result.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="horas-${result.month}.csv"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
