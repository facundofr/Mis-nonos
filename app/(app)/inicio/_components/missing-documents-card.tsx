import { FileWarning } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Card, CardHeader } from "@/components/ui/card";
import type { MissingDocumentsItem } from "@/features/documents/queries";
import { fullName } from "@/features/residents/format";

/** Pacientes con el legajo incompleto (Administración). */
export function MissingDocumentsCard({
  missing,
}: {
  missing: { items: MissingDocumentsItem[]; total: number };
}) {
  return (
    <Card aria-labelledby="faltantes">
      <CardHeader
        id="faltantes"
        title="Documentos faltantes"
        description={`${missing.total} paciente${missing.total === 1 ? "" : "s"} con el legajo incompleto.`}
      />
      <ul className="divide-y">
        {missing.items.map((item) => (
          <li key={item.residentId}>
            <Link
              href={`/pacientes/${item.residentId}?tab=legajo` as Route}
              className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/60"
            >
              <span className="flex items-center gap-2 text-[15px]">
                <FileWarning aria-hidden="true" className="size-4 text-warning-foreground" />
                {fullName(item)}
              </span>
              <span className="text-[13px] text-muted-foreground">Faltan {item.missing}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
