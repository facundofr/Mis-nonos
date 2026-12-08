import { FileDown } from "lucide-react";

import { buttonClassName } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Label } from "@/components/ui/input";
import { monthLabel, recentMonths } from "@/features/care/evolutions-export";

const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase("es-AR") + value.slice(1);

/**
 * Descargar el PDF del mes con las evoluciones del paciente (D12 del
 * roadmap). Un formulario común (GET): el mes en curso de la sede y los
 * anteriores. Solo se muestra con care.export; la ruta lo vuelve a verificar.
 */
export function MonthlyPdfForm({ residentId, today }: { residentId: string; today: string }) {
  const months = recentMonths(today);
  return (
    <form
      method="get"
      action={`/api/pacientes/${residentId}/evoluciones-pdf`}
      className="flex flex-wrap items-end gap-2 border-b px-5 py-3"
    >
      <div className="flex min-w-44 flex-1 flex-col gap-1.5 sm:flex-none">
        <Label htmlFor="evoluciones-pdf-mes">Mes</Label>
        <Select id="evoluciones-pdf-mes" name="mes" defaultValue={months[0]} className="h-11">
          {months.map((month) => (
            <option key={month} value={month}>
              {capitalize(monthLabel(month))}
            </option>
          ))}
        </Select>
      </div>
      <button type="submit" className={buttonClassName({ size: "md", variant: "outline" })}>
        <FileDown aria-hidden="true" className="size-4" />
        Descargar PDF del mes
      </button>
    </form>
  );
}
