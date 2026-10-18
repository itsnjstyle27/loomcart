import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { authenticate, register, requestPasswordReset, resetPassword, verifyEmail } from "@/server/auth/auth.service";
import { resolveSession } from "@/server/auth/session-store";
import { ConflictError, UnauthorizedError, ValidationError } from "@/server/errors";
import { sha256Hex } from "@/server/security/crypto";
import { createUser, TEST_PASSWORD } from "../support/fixtures";

const meta = { ip: "203.0.113.10", userAgent: "vitest" };

async function tokenFromEmail(template: string, to: string): Promise<string> {
  const job = await prisma.job.findFirstOrThrow({ where: { name: "email.send", payload: { path: ["to"], equals: to } }, orderBy: { createdAt: "desc" } });
  const payload = job.payload as { template: string; data: { url: string } };
  expect(payload.template).toBe(template);
  return new URL(payload.data.url).searchParams.get("token")!;
}

describe("registration and sign-in", () => {
  it("registers, stores only a hash, and opens a session", async () => {
    const session = await register({ name: "Mira Rao", email: "Mira@Example.test", password: "a-long-password-1" }, meta);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: session.userId } });
    expect(user.email).toBe("mira@example.test");
    expect(user.passwordHash).not.toContain("a-long-password-1");
    expect(user.emailVerifiedAt).toBeNull();
    // Only the SHA-256 of the session token is persisted.
    expect(await prisma.session.count({ where: { tokenHash: session.token } })).toBe(0);
    expect(await prisma.session.count({ where: { tokenHash: sha256Hex(session.token) } })).toBe(1);
    expect((await resolveSession(session.token))?.user.id).toBe(user.id);
  });

  it("verifies email with a single-use token", async () => {
    await register({ name: "Kabir", email: "kabir@example.test", password: "a-long-password-1" }, meta);
    const token = await tokenFromEmail("verify-email", "kabir@example.test");
    expect(await verifyEmail(token)).toBe(true);
    expect(await verifyEmail(token)).toBe(false);
  });

  it("rejects a duplicate email", async () => {
    await createUser({ email: "taken@example.test" });
    await expect(register({ name: "Someone", email: "taken@example.test", password: "a-long-password-1" }, meta)).rejects.toBeInstanceOf(ConflictError);
  });

  it("gives the same answer for an unknown email and a wrong password", async () => {
    await createUser({ email: "real@example.test" });
    const wrong = authenticate({ email: "real@example.test", password: "not-the-password" }, meta);
    const unknown = authenticate({ email: "ghost@example.test", password: "not-the-password" }, meta);
    await expect(wrong).rejects.toThrow("That email and password combination is not right.");
    await expect(unknown).rejects.toThrow("That email and password combination is not right.");
  });

  it("blocks suspended accounts and resolves no session for them", async () => {
    const user = await createUser({ email: "blocked@example.test" });
    const session = await authenticate({ email: "blocked@example.test", password: TEST_PASSWORD }, meta);
    await prisma.user.update({ where: { id: user.id }, data: { status: "SUSPENDED" } });
    expect(await resolveSession(session.token)).toBeNull();
    await expect(authenticate({ email: "blocked@example.test", password: TEST_PASSWORD }, meta)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe("password reset", () => {
  it("resets with a single-use token and signs out every existing session", async () => {
    await createUser({ email: "reset@example.test" });
    const before = await authenticate({ email: "reset@example.test", password: TEST_PASSWORD }, meta);
    await requestPasswordReset({ email: "reset@example.test" }, meta);
    const token = await tokenFromEmail("password-reset", "reset@example.test");

    await resetPassword({ token, password: "brand-new-password-2", confirmPassword: "brand-new-password-2" });
    expect(await resolveSession(before.token)).toBeNull();
    await expect(authenticate({ email: "reset@example.test", password: TEST_PASSWORD }, meta)).rejects.toBeInstanceOf(UnauthorizedError);
    expect((await authenticate({ email: "reset@example.test", password: "brand-new-password-2" }, meta)).userId).toBeTruthy();

    await expect(resetPassword({ token, password: "third-password-33", confirmPassword: "third-password-33" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("does not reveal whether an account exists", async () => {
    await expect(requestPasswordReset({ email: "nobody@example.test" }, meta)).resolves.toBeUndefined();
    expect(await prisma.job.count()).toBe(0);
  });
});
