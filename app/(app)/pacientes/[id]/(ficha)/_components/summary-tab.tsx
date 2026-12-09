import { Card, CardHeader } from "@/components/ui/card";
import { formatNationalId } from "@/features/residents/format";
import type { AllergyRow, ResidentRow } from "@/features/residents/queries";
import { COVERAGE_TYPES, MODALITIES } from "@/features/residents/schemas";
import { formatDateKey } from "@/lib/time/format";

import { AllergyForm, DiscardAllergyButton } from "../../../_components/allergy-forms";

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-[15px]">{value || "—"}</dd>
    </div>
  );
}

/** Pestaña "Resumen": datos personales, cobertura y médico, y alergias. */
export function SummaryTab({
  resident,
  allergies,
  age,
  canEditAllergies,
}: {
  resident: ResidentRow;
  allergies: AllergyRow[];
  age: number | null;
  /** Agregar y descartar alergias (residents.update, si no egresó). */
  canEditAllergies: boolean;
}) {
  const id = resident.id;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Datos personales" />
        <dl className="divide-y px-5 py-1">
          <Row label="DNI" value={formatNationalId(resident.nationalId)} />
          <Row
            label="Nacimiento"
            value={
              resident.birthDate
                ? `${formatDateKey(resident.birthDate)}${age !== null ? ` (${age} años)` : ""}`
                : null
            }
          />
          <Row label="Lugar de nacimiento" value={resident.birthPlace} />
          <Row label="Domicilio anterior" value={resident.previousAddress} />
          <Row
            label="Ingreso"
            value={resident.admissionDate ? formatDateKey(resident.admissionDate) : null}
          />
          <Row label="Institución que lo deriva" value={resident.referralInstitution} />
        </dl>
      </Card>
      <Card>
        <CardHeader title="Cobertura y médico" />
        <dl className="divide-y px-5 py-1">
          <Row
            label="Modalidad"
            value={MODALITIES[resident.admissionModality as keyof typeof MODALITIES]}
          />
          <Row
            label="Cobertura"
            value={[
              COVERAGE_TYPES[resident.coverageType as keyof typeof COVERAGE_TYPES],
              resident.coverageName,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
          <Row
            label={resident.coverageType === "pami" ? "N.º de beneficiario" : "N.º de afiliado"}
            value={resident.coverageMemberNumber}
          />
          <Row label="DNI en custodia" value={resident.nationalIdInCustody ? "Sí" : "No"} />
          <Row
            label="Médico de cabecera"
            value={[resident.primaryPhysicianName, resident.primaryPhysicianPhone]
              .filter(Boolean)
              .join(" · ")}
          />
        </dl>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader title="Alergias" />
        <div className="flex flex-col gap-4 p-5">
          {allergies.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin alergias registradas.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {allergies.map((allergy) => (
                <li
                  key={allergy.id}
                  className="flex items-center gap-1 rounded-full bg-danger-surface py-1 pr-1 pl-3 text-sm text-danger-surface-foreground"
                >
                  <span>
                    <b>{allergy.substance}</b>
                    {allergy.reaction ? ` · ${allergy.reaction}` : ""}
                    {allergy.severity ? ` · ${allergy.severity}` : ""}
                  </span>
                  {canEditAllergies ? (
                    <DiscardAllergyButton
                      residentId={id}
                      allergyId={allergy.id}
                      substance={allergy.substance}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canEditAllergies ? <AllergyForm residentId={id} /> : null}
        </div>
      </Card>
    </div>
  );
}
