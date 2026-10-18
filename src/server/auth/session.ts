import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { redirect, notFound } from "next/navigation";
import { UnauthorizedError } from "@/server/errors";
import { canAccessAdmin } from "@/server/auth/authorization";
import { resolveSession, type CurrentSession, type SessionUser } from "@/server/auth/session-store";
import { SESSION_COOKIE } from "@/shared/cookies";

/**
 * Session Data Access Layer for Server Components, Server Actions and Route Handlers.
 * `getSession` is memoised per request with React.cache, so the header, the page and a
 * nested component can all ask for the user while the database is queried once.
 */
export type { CurrentSession, SessionUser };

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
}

export async function clearSessionCookie() {
  (await cookies()).set(SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
}

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/**
 * Session validity depends on the current time (expiry, sliding refresh), so it is always
 * evaluated at request time: `connection()` keeps it out of any prerender or prefetch.
 */
export const getSession = cache(async (): Promise<CurrentSession | null> => {
  await connection();
  return resolveSession(await readSessionToken());
});

export async function getCurrentUser(): Promise<SessionUser | null> {
  return (await getSession())?.user ?? null;
}

/** Pages: send anonymous visitors to sign-in, preserving where they were going. */
export async function requireUserPage(nextPath: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  return user;
}

/**
 * Admin pages answer 404 (not 403) to everyone without back-office permissions so the admin
 * surface is not discoverable. (`forbidden()` would need the experimental authInterrupts flag.)
 */
export async function requireAdminPage(): Promise<SessionUser> {
  const user = await requireUserPage("/admin");
  if (!canAccessAdmin(user)) notFound();
  return user;
}

/** Route handlers and server actions: typed error instead of a redirect. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export async function requireSession(): Promise<CurrentSession> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  return session;
}

export async function requestMeta() {
  const list = await headers();
  return {
    userAgent: list.get("user-agent"),
    ip: list.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ?? list.get("x-real-ip") ?? null,
    requestId: list.get("x-request-id") ?? undefined,
  };
}
