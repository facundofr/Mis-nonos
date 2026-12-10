import { resolveEmailConfig } from "@/lib/email/config";
import { ConsoleEmailSender } from "@/lib/email/senders";
import { SmtpEmailSender } from "@/lib/email/smtp";
import type { EmailSender } from "@/lib/email/types";
import type { parseServerEnv } from "@/lib/env/schema";

let sender: EmailSender | null = null;

/**
 * Proveedor de email del worker (el mismo criterio que lib/email, que no se
 * puede importar acá por server-only): SMTP si está configurado; si no, la
 * consola, solo en desarrollo.
 */
export function workerEmailSender(env: ReturnType<typeof parseServerEnv>): EmailSender {
  if (!sender) {
    const config = resolveEmailConfig(env);
    sender = config.kind === "smtp" ? SmtpEmailSender.fromConfig(config) : new ConsoleEmailSender();
  }
  return sender;
}
