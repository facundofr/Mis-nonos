"use server";

import { revalidatePath } from "next/cache";

import { ATTENDANCE_QR_MODES } from "@/features/attendance/rotating-code";
import { rotateAttendanceToken, setAttendanceQrMode } from "@/features/attendance/service";
import { inTenant, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/forms";
import { getSiteContext } from "@/lib/site/server";

/** Código nuevo para el QR de asistencia: el impreso deja de funcionar. */
export async function rotateAttendanceTokenAction(_previous: FormState): Promise<FormState> {
  const result = await runAction("settings.manage", async (context) => {
    const { site } = await getSiteContext(context);
    await inTenant(context, (tx) => rotateAttendanceToken(tx, context.tenant, site.id));
    return {
      success:
        site.attendanceQrMode === "rotating"
          ? "Listo: el código cambió. Abrí en la pantalla de la entrada el enlace nuevo."
          : "Listo: el QR cambió. Imprimí el nuevo y reemplazá el de la entrada.",
    };
  });
  if (result?.success) revalidatePath("/configuracion/asistencia");
  return result;
}

/** Cómo se ficha (docs/decisions/0030): QR impreso o QR en una pantalla que cambia. */
export async function setAttendanceQrModeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const value = formData.get("mode");
  const mode = ATTENDANCE_QR_MODES.find((option) => option === value);
  if (!mode) return { error: "Elegí cómo se ficha." };
  const result = await runAction("settings.manage", async (context) => {
    const { site } = await getSiteContext(context);
    const changed = await inTenant(context, (tx) =>
      setAttendanceQrMode(tx, context.tenant, site.id, mode),
    );
    if (!changed.changed) return { success: "No cambió nada." };
    return {
      success:
        mode === "rotating"
          ? "Listo: ahora se ficha con el QR de la pantalla. El QR impreso ya no sirve: abrí en la pantalla de la entrada el enlace nuevo."
          : "Listo: ahora se ficha con el QR impreso. Imprimilo y pegalo en la entrada.",
    };
  });
  if (result?.success) {
    revalidatePath("/configuracion/asistencia");
    revalidatePath("/fichaje");
  }
  return result;
}
