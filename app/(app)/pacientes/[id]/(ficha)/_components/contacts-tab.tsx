import { MessageCircle, Phone } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { buttonClassName } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { telHref, whatsappHref } from "@/features/residents/format";
import type { ContactRow } from "@/features/residents/queries";

function ContactCard({
  contact,
  residentId,
  canManage,
}: {
  contact: ContactRow;
  residentId: string;
  canManage: boolean;
}) {
  const phone = contact.phoneMobile ?? contact.phonePrimary ?? contact.phoneWork;
  const roles = [
    contact.isAdmissionResponsible ? "Responsable de la internación" : null,
    contact.isLegalRepresentative ? "Referente legal" : null,
  ].filter(Boolean);
  return (
    <li className="flex items-center gap-3 px-5 py-3.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-semibold">
          {contact.emergencyPriority ? `${contact.emergencyPriority}. ` : ""}
          {contact.name}
          {contact.relationship ? (
            <span className="font-normal text-muted-foreground">
              {" "}
              · {contact.relationship.toLocaleLowerCase("es-AR")}
            </span>
          ) : null}
        </span>
        <span className="text-sm text-muted-foreground">
          {[phone, ...roles].filter(Boolean).join(" · ")}
        </span>
        {contact.availabilityNotes ? (
          <span className="text-[13px] text-muted-foreground">{contact.availabilityNotes}</span>
        ) : null}
        {canManage ? (
          <Link
            href={`/pacientes/${residentId}/contactos/${contact.id}` as Route}
            className="w-fit text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
          >
            Editar
          </Link>
        ) : null}
      </span>
      {contact.whatsapp && contact.phoneMobile ? (
        <a
          href={whatsappHref(contact.phoneMobile)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`WhatsApp a ${contact.name}`}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-card"
        >
          <MessageCircle aria-hidden="true" className="size-5" />
        </a>
      ) : null}
      {phone ? (
        <a
          href={telHref(phone)}
          aria-label={`Llamar a ${contact.name}`}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <Phone aria-hidden="true" className="size-5" />
        </a>
      ) : null}
    </li>
  );
}

/** Pestaña "Contactos", en el orden en que se llama en una emergencia. */
export function ContactsTab({
  residentId,
  contacts,
  canManage,
}: {
  residentId: string;
  contacts: ContactRow[];
  /** contacts.manage, si el paciente no egresó. */
  canManage: boolean;
}) {
  return (
    <Card>
      <CardHeader
        title="Contactos"
        description="En el orden en que hay que llamarlos en una emergencia."
        action={
          canManage ? (
            <Link
              href={`/pacientes/${residentId}/contactos/nuevo` as Route}
              className={buttonClassName({ size: "md", variant: "outline" })}
            >
              Agregar
            </Link>
          ) : undefined
        }
      />
      {contacts.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">Sin contactos cargados.</p>
      ) : (
        <ul className="divide-y">
          {contacts.map((contact) => (
            <ContactCard
              key={contact.id}
              contact={contact}
              residentId={residentId}
              canManage={canManage}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}
