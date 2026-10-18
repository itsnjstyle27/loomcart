/**
 * Cookie names shared by proxy.ts and server code. Values are opaque random tokens; the
 * server stores only their SHA-256 digests (sessions, guest carts).
 *
 * In production the session uses the `__Host-` prefix, which browsers only accept with
 * Secure, Path=/ and no Domain, so it cannot be set or overwritten by a subdomain.
 */
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-lc_session" : "lc_session";
/** Anonymous visitor id: joins pre-login behaviour to the account after sign-in. */
export const VISITOR_COOKIE = "lc_vid";
/** Guest cart token. */
export const CART_COOKIE = "lc_cart";
/** Guest recently-viewed product ids (most recent first, max 10). */
export const RECENTLY_VIEWED_COOKIE = "lc_rv";

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
export const VISITOR_TTL_SECONDS = 60 * 60 * 24 * 365;
