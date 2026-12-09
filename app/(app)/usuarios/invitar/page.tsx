import type { Metadata } from "next";

import { PageHeader } from "@/components/ui/page-header";
import { specialtyOptions } from "@/features/care/queries";
import { inTenant } from "@/lib/actions";
import { requirePermission } from "@/lib/auth/authorization";

import { InviteForm } from "../_components/create-forms";

export const metadata: Metadata = { title: "Invitar usuario" };

/** Invitar usuario (diseño InvitarUsuario). */
export default async function InviteUserPage() {
  const context = await requirePermission("users.manage");
  const specialties = await inTenant(context, (tx) => specialtyOptions(tx));
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <PageHeader
        title="Invitar usuario"
        description="Para quien tiene email. Si la persona no usa email, creale un usuario."
        back={{ href: "/usuarios", label: "Usuarios y roles" }}
      />
      <div className="rounded-[14px] border bg-card p-5">
        <InviteForm specialties={specialties} />
      </div>
    </div>
  );
}
