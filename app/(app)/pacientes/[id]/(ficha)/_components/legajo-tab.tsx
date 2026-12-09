import { DocumentChecklist } from "@/components/documents/document-checklist";
import { Card, CardHeader } from "@/components/ui/card";
import type { ResidentDocumentItem } from "@/features/documents/queries";
import type { DocumentTypeRow } from "@/features/settings/queries";

/** Pestaña "Legajo": qué documentación está completa y, con permiso, las fotos. */
export function LegajoTab({
  residentId,
  modality,
  types,
  documents,
  canSeeFiles,
  discharged,
}: {
  residentId: string;
  modality: string;
  types: DocumentTypeRow[];
  documents: Map<string, ResidentDocumentItem>;
  /** documents.files: ve y carga las fotos. */
  canSeeFiles: boolean;
  discharged: boolean;
}) {
  return (
    <Card>
      <CardHeader
        title="Legajo"
        description={
          canSeeFiles
            ? "Documentación del ingreso. Las fotos son privadas: cada apertura queda registrada."
            : "Qué documentación está completa. Las fotos las ve Administración."
        }
      />
      <DocumentChecklist
        residentId={residentId}
        modality={modality}
        types={types}
        documents={documents}
        canFiles={canSeeFiles && !discharged}
      />
    </Card>
  );
}
