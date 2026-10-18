import type { UserRole } from "@/generated/prisma/enums";
import { prisma, type Db } from "@/server/db/client";
import { opaqueDigest, randomToken, sha256Hex } from "@/server/security/crypto";
import { SESSION_TTL_SECONDS } from "@/shared/cookies";

/**
 * Framework-agnostic session persistence (no cookies, no React). The Next-specific layer in
 * session.ts reads/writes the cookie and memoises per request.
 *
 * Opaque random token in the cookie; only its SHA-256 digest is stored. Server-side sessions
 * (vs. stateless JWTs) make logout, "sign out everywhere", suspension and password-reset
 * revocation take effect immediately.
 */
export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  emailVerified: boolean;
};

export type CurrentSession = { sessionId: string; user: SessionUser };

const SLIDING_REFRESH_MS = 24 * 60 * 60 * 1_000;

export async function createSession(db: Db, userId: string, meta: { userAgent?: string | null; ip?: string | null }) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1_000);
  await db.session.create({
    data: {
      userId,
      tokenHash: sha256Hex(token),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
      ipHash: meta.ip ? opaqueDigest(meta.ip) : null,
    },
  });
  return { token, expiresAt };
}

/** Resolve a raw cookie token to an active session for an active user. */
export async function resolveSession(token: string | undefined): Promise<CurrentSession | null> {
  if (!token || token.length > 128) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256Hex(token) },
    select: {
      id: true,
      expiresAt: true,
      lastSeenAt: true,
      user: { select: { id: true, email: true, name: true, role: true, status: true, emailVerifiedAt: true, deletedAt: true } },
    },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  const { user } = session;
  if (user.deletedAt || user.status !== "ACTIVE") return null;

  if (Date.now() - session.lastSeenAt.getTime() > SLIDING_REFRESH_MS) {
    // Sliding expiry, written at most once a day per session to keep reads cheap.
    await prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1_000) },
    });
  }
  return {
    sessionId: session.id,
    user: { id: user.id, email: user.email, name: user.name, role: user.role, emailVerified: Boolean(user.emailVerifiedAt) },
  };
}

export async function revokeSessionByToken(token: string | undefined) {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: sha256Hex(token) } });
}
