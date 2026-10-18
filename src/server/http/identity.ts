import "server-only";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/server/auth/session";
import { randomToken } from "@/server/security/crypto";
import { decodeHistoryCookie, encodeHistoryCookie, type ViewEntry } from "@/server/recently-viewed/history";
import type { CartOwner } from "@/server/cart/cart.service";
import type { EventSubject } from "@/server/events/event.service";
import { CART_COOKIE, RECENTLY_VIEWED_COOKIE, VISITOR_COOKIE, VISITOR_TTL_SECONDS } from "@/shared/cookies";

/**
 * Request identity for anonymous and signed-in shoppers: who is this (session user, visitor
 * id) and which guest state (cart token, recently viewed) do they carry. Cookies are
 * HttpOnly; their values are opaque and validated on read.
 *
 * Read helpers work in Server Components; `ensure*` / `write*` helpers set cookies and are
 * for Route Handlers and Server Actions only.
 */
const base = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };
const visitorPattern = /^[A-Za-z0-9_-]{16,64}$/;

export async function readVisitorId(): Promise<string | null> {
  const value = (await cookies()).get(VISITOR_COOKIE)?.value;
  return value && visitorPattern.test(value) ? value : null;
}

export async function ensureVisitorId(): Promise<string> {
  const existing = await readVisitorId();
  if (existing) return existing;
  const id = randomToken(16);
  (await cookies()).set(VISITOR_COOKIE, id, { ...base, maxAge: VISITOR_TTL_SECONDS });
  return id;
}

export async function readGuestCartToken(): Promise<string | null> {
  const value = (await cookies()).get(CART_COOKIE)?.value;
  return value && /^[A-Za-z0-9_-]{20,64}$/.test(value) ? value : null;
}

export async function writeGuestCartToken(token: string | null) {
  const store = await cookies();
  if (token) store.set(CART_COOKIE, token, { ...base, maxAge: 30 * 86_400 });
  else store.set(CART_COOKIE, "", { ...base, maxAge: 0 });
}

export async function readGuestHistory(): Promise<ViewEntry[]> {
  return decodeHistoryCookie((await cookies()).get(RECENTLY_VIEWED_COOKIE)?.value);
}

export async function writeGuestHistory(list: ViewEntry[] | null) {
  const store = await cookies();
  if (list && list.length > 0) store.set(RECENTLY_VIEWED_COOKIE, encodeHistoryCookie(list), { ...base, maxAge: 90 * 86_400 });
  else store.set(RECENTLY_VIEWED_COOKIE, "", { ...base, maxAge: 0 });
}

/** Cart owner: the account cart when signed in, otherwise the guest cart cookie. */
export async function getCartOwner(): Promise<CartOwner> {
  const user = await getCurrentUser();
  return user ? { userId: user.id, guestToken: null } : { userId: null, guestToken: await readGuestCartToken() };
}

/** Event subject for handlers/actions (creates the visitor cookie if missing). */
export async function getEventSubject(): Promise<EventSubject> {
  const [user, sessionId] = await Promise.all([getCurrentUser(), ensureVisitorId()]);
  return { userId: user?.id ?? null, sessionId };
}

/** Read-only subject for Server Components (no cookie writes during render). */
export async function readSubject(): Promise<{ userId: string | null; sessionId: string | null }> {
  const [user, sessionId] = await Promise.all([getCurrentUser(), readVisitorId()]);
  return { userId: user?.id ?? null, sessionId };
}
