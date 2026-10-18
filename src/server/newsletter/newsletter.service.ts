import { emailSchema } from "@/shared/schemas/auth";
import { prisma } from "@/server/db/client";
import { ValidationError } from "@/server/errors";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";

/** Newsletter sign-up. Idempotent and enumeration-safe: the response is the same either way. */
export async function subscribe(rawEmail: unknown, source: string, ip: string): Promise<void> {
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) throw new ValidationError("Enter a valid email address.", { email: ["Enter a valid email address."] });
  await enforceRateLimit(policies.newsletter, ip);
  await prisma.newsletterSubscriber.createMany({ data: [{ email: parsed.data, source: source.slice(0, 40) }], skipDuplicates: true });
}
