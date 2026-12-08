"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

/** Enlace de una invitación, con el botón para copiarlo (mandarlo por WhatsApp). */
export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/50 p-3">
      <span className="text-[13px] font-medium">Enlace de invitación (vence en 72 h)</span>
      <code className="font-mono text-xs break-all text-muted-foreground">{link}</code>
      <Button
        variant="outline"
        size="md"
        className="self-start"
        onClick={async () => {
          await navigator.clipboard.writeText(link);
          setCopied(true);
        }}
      >
        {copied ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
        {copied ? "Copiado" : "Copiar enlace"}
      </Button>
    </div>
  );
}
