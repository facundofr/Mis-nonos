import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";

import { formatDateKey, formatDateTime } from "@/lib/time/format";

import { formatNationalId, fullName } from "../residents/format";
import { COVERAGE_TYPES } from "../residents/schemas";
import type { MonthlyEvolutionsReport } from "./evolutions-export";
import { monthLabel } from "./evolutions-export";
import { ENCOUNTER_LOCATIONS, EVOLUTION_REASON, type EncounterLocation } from "./schemas";

/*
 * Evoluciones del mes de un paciente (D12 del roadmap), para las auditorías
 * de PAMI. Mismo estilo que la hoja de derivación (features/emergency):
 * generado en el servidor, igual en cualquier equipo. Solo las vigentes: las
 * anuladas no van.
 */

const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingHorizontal: 36,
    paddingBottom: 54,
    fontSize: 10.5,
    fontFamily: "Helvetica",
    color: "#16201E",
    lineHeight: 1.35,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottom: "2pt solid #863A2A",
    paddingBottom: 10,
    marginBottom: 14,
  },
  kicker: { fontSize: 9, color: "#863A2A", textTransform: "uppercase", letterSpacing: 1 },
  name: { fontSize: 18, fontFamily: "Helvetica-Bold", marginTop: 2 },
  muted: { color: "#57625F" },
  right: { alignItems: "flex-end", maxWidth: 220 },
  bold: { fontFamily: "Helvetica-Bold" },
  label: {
    fontSize: 8.5,
    color: "#57625F",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  summary: { marginBottom: 12 },
  entry: { borderTop: "1pt solid #DFE6E3", paddingVertical: 8 },
  entryHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  entryAuthor: { color: "#57625F", marginBottom: 4 },
  paragraph: { marginTop: 3 },
  empty: { borderTop: "1pt solid #DFE6E3", paddingVertical: 10, color: "#57625F" },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 36,
    right: 36,
    fontSize: 8,
    color: "#57625F",
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

export interface MonthlyEvolutionsInput {
  report: MonthlyEvolutionsReport;
  generatedAt: Date;
  generatedBy: string;
}

function MonthlyEvolutions({ report, generatedAt, generatedBy }: MonthlyEvolutionsInput) {
  const { resident, site, month, encounters } = report;
  const timeZone = site.timezone;
  const identity = [
    resident.nationalId ? `DNI ${formatNationalId(resident.nationalId)}` : null,
    resident.roomLabel ? `Hab. ${resident.roomLabel}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const coverage = [
    COVERAGE_TYPES[resident.coverageType as keyof typeof COVERAGE_TYPES],
    resident.coverageName,
    resident.coverageMemberNumber ? `N.º ${resident.coverageMemberNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const specialties = new Set(encounters.map((encounter) => encounter.specialtyName)).size;
  const title = `Evoluciones de ${monthLabel(month)}`;

  return (
    <Document title={title} author={site.name}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.kicker}>{title}</Text>
            <Text style={styles.name}>{fullName(resident)}</Text>
            {identity ? <Text style={styles.muted}>{identity}</Text> : null}
            {coverage ? <Text style={styles.muted}>{coverage}</Text> : null}
          </View>
          <View style={styles.right}>
            <Text style={styles.bold}>{site.name}</Text>
            {site.address ? <Text style={styles.muted}>{site.address}</Text> : null}
            {site.phone ? <Text style={styles.muted}>Tel. {site.phone}</Text> : null}
          </View>
        </View>

        <View style={styles.summary}>
          <Text style={styles.label}>Resumen</Text>
          <Text>
            {encounters.length === 0
              ? "Sin evoluciones vigentes en el mes."
              : `${encounters.length} ${encounters.length === 1 ? "registro" : "registros"} de ${specialties} ${specialties === 1 ? "especialidad" : "especialidades"}, del más viejo al más nuevo. No incluye los anulados.`}
          </Text>
        </View>

        {encounters.length === 0 ? (
          <Text style={styles.empty}>
            No hay evoluciones ni atenciones registradas en {monthLabel(month)}.
          </Text>
        ) : (
          encounters.map((encounter) => {
            const isEvolution = encounter.reason === EVOLUTION_REASON && !encounter.professionalId;
            const author = encounter.professionalName ?? encounter.authorName;
            const profession = encounter.professionalName ? null : encounter.authorProfession;
            return (
              <View key={encounter.id} style={styles.entry} wrap>
                <View style={styles.entryHead} minPresenceAhead={40}>
                  <Text style={styles.bold}>{encounter.specialtyName}</Text>
                  <Text style={styles.muted}>{formatDateTime(encounter.occurredAt, timeZone)}</Text>
                </View>
                <Text style={styles.entryAuthor}>
                  {[author, profession].filter(Boolean).join(" · ")}
                  {isEvolution
                    ? ""
                    : ` · ${ENCOUNTER_LOCATIONS[encounter.location as EncounterLocation] ?? "Atención"}`}
                </Text>
                {!isEvolution ? <Text style={styles.bold}>{encounter.reason}</Text> : null}
                {encounter.notes ? <Text style={styles.paragraph}>{encounter.notes}</Text> : null}
                {encounter.instructions ? (
                  <Text style={styles.paragraph}>
                    <Text style={styles.bold}>Indicaciones: </Text>
                    {encounter.instructions}
                  </Text>
                ) : null}
                {encounter.nextControlOn ? (
                  <Text style={styles.paragraph}>
                    <Text style={styles.bold}>Próximo control: </Text>
                    {formatDateKey(encounter.nextControlOn)}
                  </Text>
                ) : null}
              </View>
            );
          })
        )}

        <View style={styles.footer} fixed>
          <Text>
            Generado {formatDateTime(generatedAt, timeZone)} por {generatedBy} · registrado en la
            auditoría
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Confidencial · datos de salud · ${pageNumber}/${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}

export function renderMonthlyEvolutions(input: MonthlyEvolutionsInput): Promise<Buffer> {
  return renderToBuffer(<MonthlyEvolutions {...input} />);
}
