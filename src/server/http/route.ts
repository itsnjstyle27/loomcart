import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAppError, RateLimitError, ValidationError, type AppError } from "@/server/errors";
import { logger, reportError, withRequestContext } from "@/server/observability/logger";

/**
 * Route Handler adapter: request id propagation, CSRF origin check for state-changing
 * methods, typed error → HTTP mapping, and one structured access-log line per request.
 * Handlers stay thin: parse input, call a service, return a DTO.
 */
export type RouteContext<P> = { params: Promise<P>; requestId: string };
type Handler<P> = (request: NextRequest, context: RouteContext<P>) => Promise<Response>;
type Options = { csrf?: boolean };

const log = logger.child("http");
const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type ErrorBody = {
  error: { code: string; message: string; fieldErrors?: Record<string, string[]>; details?: Record<string, unknown>; requestId: string };
};

export function errorResponse(error: AppError, requestId: string): NextResponse<ErrorBody> {
  const body: ErrorBody = {
    error: {
      code: error.code,
      message: error.expose ? error.message : "Something went wrong.",
      ...(error instanceof ValidationError ? { fieldErrors: error.fieldErrors } : {}),
      ...(error.expose && error.details && !(error instanceof ValidationError) ? { details: error.details } : {}),
      requestId,
    },
  };
  const headers = new Headers({ "x-request-id": requestId });
  if (error instanceof RateLimitError) headers.set("retry-after", String(error.retryAfterSeconds));
  return NextResponse.json(body, { status: error.status, headers });
}

/**
 * Same-origin check. SameSite=Lax cookies already stop most cross-site POSTs; this is the
 * second layer (OWASP "verify origin with standard headers").
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  return fetchSite === null || fetchSite === "same-origin" || fetchSite === "none";
}

class CrossOriginError extends Error {}

export function route<P = Record<string, never>>(handler: Handler<P>, options: Options = {}) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    const requestId = request.headers.get("x-request-id") ?? randomUUID();
    const started = performance.now();
    return withRequestContext({ requestId }, async () => {
      let response: Response;
      try {
        if (options.csrf !== false && unsafeMethods.has(request.method) && !isSameOrigin(request)) {
          throw new CrossOriginError();
        }
        response = await handler(request, { params: context.params, requestId });
      } catch (error) {
        if (error instanceof CrossOriginError) {
          response = NextResponse.json(
            { error: { code: "FORBIDDEN", message: "Cross-origin request rejected.", requestId } },
            { status: 403 },
          );
        } else if (isAppError(error)) {
          response = errorResponse(error, requestId);
          if (error.status >= 500) reportError(error, { requestId, path: request.nextUrl.pathname });
        } else {
          reportError(error, { requestId, path: request.nextUrl.pathname, method: request.method });
          response = NextResponse.json(
            { error: { code: "INTERNAL_ERROR", message: "Something went wrong.", requestId } },
            { status: 500 },
          );
        }
      }
      response.headers.set("x-request-id", requestId);
      log.info("request", {
        method: request.method,
        path: request.nextUrl.pathname,
        status: response.status,
        durationMs: Math.round(performance.now() - started),
      });
      return response;
    });
  };
}

const MAX_JSON_BYTES = 64 * 1024;

/** Parse and validate a JSON body with a size cap. Unknown keys are stripped (no mass assignment). */
export async function parseJson<S extends z.ZodType>(request: Request, schema: S, maxBytes = MAX_JSON_BYTES): Promise<z.infer<S>> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > maxBytes) throw new ValidationError("Request body is too large.");
  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > maxBytes) throw new ValidationError("Request body is too large.");
    raw = text.length === 0 ? {} : JSON.parse(text);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError("Request body must be valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  return parsed.data;
}

export function parseQuery<S extends z.ZodType>(request: NextRequest, schema: S): z.infer<S> {
  const parsed = schema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) throw ValidationError.fromZod(parsed.error);
  return parsed.data;
}

export function json<T>(data: T, init: ResponseInit = {}): NextResponse<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return NextResponse.json(data, { ...init, headers });
}
