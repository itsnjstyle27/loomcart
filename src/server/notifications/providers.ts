import { logger } from "@/server/observability/logger";

/**
 * Email delivery behind a provider interface. Business code never imports a vendor SDK;
 * swapping Resend for SES/Postmark is a new class here plus an env value.
 */
export type EmailMessage = { to: string; subject: string; html: string; text: string; tag: string };

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<{ id: string }>;
}

const log = logger.child("email");

/** Development: keeps the last 50 messages in memory for the /dev/mailbox page. */
export type CapturedEmail = EmailMessage & { id: string; sentAt: string };
const globalForMailbox = globalThis as unknown as { __loomcartMailbox?: CapturedEmail[] };

export function devMailbox(): CapturedEmail[] {
  globalForMailbox.__loomcartMailbox ??= [];
  return globalForMailbox.__loomcartMailbox;
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";
  async send(message: EmailMessage) {
    const id = `dev_${Date.now().toString(36)}`;
    if (process.env.NODE_ENV === "production") {
      // Never print bodies in production logs: they can contain one-time links.
      log.warn("email not delivered: console provider in production", { tag: message.tag, to: maskEmail(message.to) });
      return { id };
    }
    const mailbox = devMailbox();
    mailbox.unshift({ ...message, id, sentAt: new Date().toISOString() });
    mailbox.length = Math.min(mailbox.length, 50);
    log.info("email captured (open /dev/mailbox)", { tag: message.tag, to: message.to, subject: message.subject });
    return { id };
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        tags: [{ name: "category", value: message.tag }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // Throwing lets the job queue retry with backoff.
      throw new Error(`Resend responded ${response.status}`);
    }
    const body = (await response.json()) as { id?: string };
    return { id: body.id ?? "unknown" };
  }
}

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}

let provider: EmailProvider | undefined;

export function getEmailProvider(): EmailProvider {
  if (provider) return provider;
  if (process.env.EMAIL_PROVIDER === "resend") {
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY.");
    provider = new ResendEmailProvider(key, process.env.EMAIL_FROM ?? "LoomCart <orders@loomcart.test>");
  } else {
    provider = new ConsoleEmailProvider();
  }
  return provider;
}
