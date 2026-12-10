import { MessageSquareQuote } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listSnippets, specialtyOptions } from "@/features/care/queries";
import { inTenant } from "@/lib/actions";
import { requirePermission } from "@/lib/auth/authorization";
import { cn } from "@/lib/utils";

import { SnippetForm, SnippetMoveButtons } from "./snippet-forms";

export const metadata: Metadata = { title: "Frases frecuentes" };

/**
 * Frases frecuentes por especialidad (D14 del roadmap): aparecen como
 * botones sobre el texto de la evolución. Las gestiona quien gestiona las
 * especialidades (care.manage: Master y Administración).
 */
export default async function SnippetsSettingsPage({
  searchParams,
}: PageProps<"/configuracion/frases">) {
  const context = await requirePermission("care.manage");
  const query = await searchParams;
  const requested = z.uuid().safeParse(query.especialidad);

  const data = await inTenant(context, async (tx) => {
    const specialties = await specialtyOptions(tx);
    const selected =
      specialties.find((item) => requested.success && item.id === requested.data) ??
      specialties[0] ??
      null;
    return {
      specialties,
      selected,
      snippets: selected ? await listSnippets(tx, { specialtyId: selected.id }) : [],
    };
  });
  const { specialties, selected, snippets } = data;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title="Frases frecuentes"
        description="Aparecen como botones sobre el texto de la evolución: con un toque, la frase se suma al final. Cada especialidad tiene las suyas."
        back={{ href: "/configuracion", label: "Configuración" }}
      />

      {selected ? (
        <>
          <nav aria-label="Especialidad" className="flex gap-2 overflow-x-auto pb-1">
            {specialties.map((item) => {
              const current = item.id === selected.id;
              return (
                <Link
                  key={item.id}
                  href={`/configuracion/frases?especialidad=${item.id}` as Route}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium",
                    current
                      ? "border-primary-ink bg-secondary text-secondary-foreground"
                      : "bg-card text-muted-foreground",
                  )}
                >
                  {item.name}
                </Link>
              );
            })}
          </nav>

          <Card>
            <CardHeader
              title={`Frases de ${selected.name}`}
              description="En este orden aparecen al evolucionar."
            />
            {snippets.length === 0 ? (
              <EmptyState icon={MessageSquareQuote} title="Sin frases">
                Agregá las que más se repiten en las evoluciones de {selected.name}.
              </EmptyState>
            ) : (
              <ul className="divide-y">
                {snippets.map((snippet, index) => (
                  <li key={snippet.id} className="flex flex-col">
                    <div className="flex items-start justify-between gap-3 px-5 py-3">
                      <span className="flex min-w-0 flex-col gap-1.5">
                        <span
                          className={cn(
                            "text-[15px] break-words",
                            !snippet.active && "text-muted-foreground",
                          )}
                        >
                          {snippet.text}
                        </span>
                        {snippet.active ? null : (
                          <span>
                            <Badge>Inactiva</Badge>
                          </span>
                        )}
                      </span>
                      <SnippetMoveButtons
                        snippetId={snippet.id}
                        first={index === 0}
                        last={index === snippets.length - 1}
                        text={snippet.text}
                      />
                    </div>
                    <details className="px-5 pb-3">
                      <summary className="cursor-pointer text-sm font-medium text-primary-ink">
                        Editar
                      </summary>
                      <div className="pt-3">
                        <SnippetForm specialtyId={selected.id} snippet={snippet} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title={`Agregar frase a ${selected.name}`} />
            <div className="p-5">
              {/* La clave rearma el formulario al cambiar de especialidad. */}
              <SnippetForm key={selected.id} specialtyId={selected.id} />
            </div>
          </Card>
        </>
      ) : (
        <div className="rounded-[14px] border bg-card">
          <EmptyState icon={MessageSquareQuote} title="Sin especialidades activas">
            Primero agregá una especialidad en Especialidades.
          </EmptyState>
        </div>
      )}
    </div>
  );
}
