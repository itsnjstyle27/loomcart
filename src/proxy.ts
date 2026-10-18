import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/shared/cookies";

/**
 * Network-boundary concerns only (Next 16 `proxy`, formerly middleware):
 *  1. Request ids: accept an upstream `x-request-id` or mint one, forward it to the app and
 *     echo it on the response so logs, error pages and support tickets correlate.
 *  2. Optimistic auth redirect: no session cookie on a protected path → /login. This is a UX
 *     shortcut, not authorization; every page, action and handler re-verifies the session
 *     and role server-side (see server/auth/session.ts).
 *
 * Deliberately sets no cookies on page responses so prerendered shells stay CDN-cacheable.
 */
const protectedPrefixes = ["/account", "/checkout", "/admin"];
const requestIdPattern = /^[A-Za-z0-9-]{8,64}$/;

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    if (!request.cookies.has(SESSION_COOKIE)) {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", `${pathname}${search}`);
      return NextResponse.redirect(login);
    }
  }

  const incoming = request.headers.get("x-request-id");
  const requestId = incoming && requestIdPattern.test(incoming) ? incoming : crypto.randomUUID();
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|robots.txt|sitemap.xml|uploads/).*)"],
};
