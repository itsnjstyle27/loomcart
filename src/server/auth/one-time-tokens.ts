import type { Db } from "@/server/db/client";
import { randomToken, sha256Hex } from "@/server/security/crypto";

/**
 * Single-use tokens for email verification and password reset. Only digests are stored;
 * consumption is one conditional UPDATE … RETURNING, so two concurrent clicks on the same
 * link cannot both succeed.
 */
export type TokenKind = "verify-email" | "password-reset";

const ttlMs: Record<TokenKind, number> = {
  "verify-email": 24 * 60 * 60_000,
  "password-reset": 30 * 60_000,
};

export async function issueToken(db: Db, kind: TokenKind, userId: string): Promise<string> {
  const token = randomToken(32);
  const data = { userId, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + ttlMs[kind]) };
  if (kind === "verify-email") {
    await db.emailVerificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    await db.emailVerificationToken.create({ data });
  } else {
    // A new reset link invalidates any older outstanding one.
    await db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    await db.passwordResetToken.create({ data });
  }
  return token;
}

/** Returns the owning user id, or null if the token is unknown, used, or expired. */
export async function consumeToken(db: Db, kind: TokenKind, token: string): Promise<string | null> {
  if (token.length < 20 || token.length > 128) return null;
  const hash = sha256Hex(token);
  const rows =
    kind === "verify-email"
      ? await db.$queryRaw<{ userId: string }[]>`
          UPDATE "EmailVerificationToken" SET "usedAt" = now()
          WHERE "tokenHash" = ${hash} AND "usedAt" IS NULL AND "expiresAt" > now()
          RETURNING "userId"`
      : await db.$queryRaw<{ userId: string }[]>`
          UPDATE "PasswordResetToken" SET "usedAt" = now()
          WHERE "tokenHash" = ${hash} AND "usedAt" IS NULL AND "expiresAt" > now()
          RETURNING "userId"`;
  return rows[0]?.userId ?? null;
}
