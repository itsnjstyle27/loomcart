import { z } from "zod";
import { prisma, transaction, isUniqueViolation } from "@/server/db/client";
import { ConflictError, UnauthorizedError, ValidationError, NotFoundError } from "@/server/errors";
import { createSession } from "@/server/auth/session-store";
import { hashPassword, needsRehash, timingSafeDummyHash, verifyPassword } from "@/server/auth/password";
import { consumeToken, issueToken } from "@/server/auth/one-time-tokens";
import { queueEmail } from "@/server/notifications/notification.service";
import { kickJobs } from "@/server/jobs/queue";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";
import { logger } from "@/server/observability/logger";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  profileSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/shared/schemas/auth";

/**
 * Authentication use cases. Pure application logic: no cookies, no redirects. The transport
 * layer (server actions) owns those, which keeps this service testable against a real DB.
 */
export type RequestMeta = { userAgent?: string | null; ip?: string | null };
export type IssuedSession = { userId: string; token: string; expiresAt: Date };

const log = logger.child("auth");

function appUrl(path: string) {
  return new URL(path, process.env.APP_URL ?? "http://localhost:3000").toString();
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw ValidationError.fromZod(result.error);
  return result.data;
}

export async function register(input: unknown, meta: RequestMeta): Promise<IssuedSession> {
  const data = parse(registerSchema, input);
  await enforceRateLimit(policies.register, meta.ip ?? "unknown");
  const passwordHash = await hashPassword(data.password);

  try {
    const result = await transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: data.email, name: data.name, passwordHash } });
      const token = await issueToken(tx, "verify-email", user.id);
      await queueEmail(tx, "verify-email", user.email, { name: user.name, url: appUrl(`/verify-email?token=${token}`) });
      const session = await createSession(tx, user.id, meta);
      return { userId: user.id, ...session };
    });
    kickJobs();
    log.info("user registered", { userId: result.userId });
    return result;
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Registration necessarily reveals whether an email exists; the rate limit above bounds
      // how fast that can be probed.
      throw new ConflictError("An account with this email already exists. Try signing in instead.");
    }
    throw error;
  }
}

export async function authenticate(input: unknown, meta: RequestMeta): Promise<IssuedSession> {
  const data = parse(loginSchema, input);
  const ip = meta.ip ?? "unknown";
  await enforceRateLimit(policies.loginIp, ip);
  await enforceRateLimit(policies.login, `${data.email}|${ip}`);

  const user = await prisma.user.findUnique({
    where: { email: data.email },
    select: { id: true, passwordHash: true, status: true, deletedAt: true },
  });
  // Always run one scrypt verification so response time does not reveal whether the account exists.
  const valid = await verifyPassword(data.password, user?.passwordHash ?? (await timingSafeDummyHash()));
  if (!user || !valid || user.deletedAt) {
    log.info("sign-in failed", { reason: user ? "bad-password" : "unknown-email" });
    throw new UnauthorizedError("That email and password combination is not right.");
  }
  if (user.status !== "ACTIVE") throw new UnauthorizedError("This account is suspended. Contact support for help.");

  const rehash = needsRehash(user.passwordHash) ? await hashPassword(data.password) : undefined;
  const session = await transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), ...(rehash ? { passwordHash: rehash } : {}) } });
    return createSession(tx, user.id, meta);
  });
  log.info("signed in", { userId: user.id });
  return { userId: user.id, ...session };
}

export async function requestPasswordReset(input: unknown, meta: RequestMeta): Promise<void> {
  const data = parse(forgotPasswordSchema, input);
  await enforceRateLimit(policies.passwordReset, `${data.email}|${meta.ip ?? "unknown"}`);
  const user = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true, name: true, email: true, status: true } });
  // Identical outcome whether or not the account exists (no enumeration).
  if (!user || user.status !== "ACTIVE") return;
  await transaction(async (tx) => {
    const token = await issueToken(tx, "password-reset", user.id);
    await queueEmail(tx, "password-reset", user.email, { name: user.name, url: appUrl(`/reset-password?token=${token}`) });
  });
  kickJobs();
}

export async function resetPassword(input: unknown): Promise<void> {
  const data = parse(resetPasswordSchema, input);
  const passwordHash = await hashPassword(data.password);
  await transaction(async (tx) => {
    const userId = await consumeToken(tx, "password-reset", data.token);
    if (!userId) throw new ValidationError("This reset link is invalid or has expired. Request a new one.");
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    // Anyone holding an old session (possibly whoever prompted the reset) is signed out.
    await tx.session.deleteMany({ where: { userId } });
  });
}

export async function verifyEmail(token: string): Promise<boolean> {
  return transaction(async (tx) => {
    const userId = await consumeToken(tx, "verify-email", token);
    if (!userId) return false;
    await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    return true;
  });
}

export async function resendVerification(userId: string): Promise<void> {
  await enforceRateLimit(policies.passwordReset, `verify:${userId}`);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, emailVerifiedAt: true } });
  if (!user) throw new NotFoundError("Account");
  if (user.emailVerifiedAt) return;
  await transaction(async (tx) => {
    const token = await issueToken(tx, "verify-email", user.id);
    await queueEmail(tx, "verify-email", user.email, { name: user.name, url: appUrl(`/verify-email?token=${token}`) });
  });
  kickJobs();
}

export async function changePassword(userId: string, currentSessionId: string, input: unknown): Promise<void> {
  const data = parse(changePasswordSchema, input);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) throw new NotFoundError("Account");
  if (!(await verifyPassword(data.currentPassword, user.passwordHash))) {
    throw new ValidationError("Your current password is not right.", { currentPassword: ["Your current password is not right."] });
  }
  const passwordHash = await hashPassword(data.newPassword);
  await transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId, id: { not: currentSessionId } } });
  });
}

export async function updateProfile(userId: string, input: unknown) {
  const data = parse(profileSchema, input);
  return prisma.user.update({ where: { id: userId }, data: { name: data.name }, select: { id: true, name: true } });
}

export async function listSessions(userId: string) {
  return prisma.session.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, userAgent: true, createdAt: true, lastSeenAt: true },
  });
}

/** Scoped by userId: a user can only revoke their own sessions. */
export async function revokeSession(userId: string, sessionId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { id: sessionId, userId } });
}

export async function revokeOtherSessions(userId: string, currentSessionId: string): Promise<number> {
  const result = await prisma.session.deleteMany({ where: { userId, id: { not: currentSessionId } } });
  return result.count;
}
