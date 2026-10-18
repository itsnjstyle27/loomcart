import type { Db } from "@/server/db/client";
import { enqueueJob, type JobPayload } from "@/server/jobs/queue";
import { logger } from "@/server/observability/logger";
import { getEmailProvider, maskEmail } from "@/server/notifications/providers";
import { templates, type TemplateData, type TemplateName } from "@/server/notifications/templates";

/**
 * Notifications are queued, never sent inline: callers enqueue inside their transaction
 * (outbox), the worker renders and delivers with retries. A slow or failing email provider
 * therefore never slows checkout or loses a confirmation.
 */
const log = logger.child("notifications");

export async function queueEmail<T extends TemplateName>(db: Db, template: T, to: string, data: TemplateData<T>) {
  await enqueueJob(db, "email.send", { template, to, data: data as Record<string, unknown> });
}

function isTemplate(name: string): name is TemplateName {
  return Object.hasOwn(templates, name);
}

/** Job handler. */
export async function deliverEmailJob(payload: JobPayload<"email.send">) {
  if (!isTemplate(payload.template)) throw new Error(`Unknown email template ${payload.template}`);
  const render = templates[payload.template] as (data: unknown) => { subject: string; html: string; text: string };
  const message = render(payload.data);
  const result = await getEmailProvider().send({ ...message, to: payload.to, tag: payload.template });
  log.info("email delivered", { template: payload.template, to: maskEmail(payload.to), providerId: result.id });
}
