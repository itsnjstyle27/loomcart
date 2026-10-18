import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Structured logger. JSON lines in production (ready for any log shipper), compact text in
 * development. Values under sensitive keys are redacted recursively, so passwords, tokens,
 * signatures and card data cannot leak through a careless `logger.info("...", { body })`.
 *
 * Extension point: `reportError` is the single funnel for unexpected failures; wire Sentry or
 * OpenTelemetry there (see instrumentation.ts `onRequestError`).
 */
type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const levelOrder: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const sensitiveKey = /pass(word)?|secret|token|authorization|cookie|signature|card|cvv|otp|api[-_]?key|vpa/i;

type RequestContext = { requestId?: string; userId?: string };
export const requestContext = new AsyncLocalStorage<RequestContext>();

export function withRequestContext<T>(context: RequestContext, fn: () => T): T {
  return requestContext.run(context, fn);
}

function configuredLevel(): Level {
  const value = process.env.LOG_LEVEL;
  if (value === "debug" || value === "info" || value === "warn" || value === "error") return value;
  return process.env.NODE_ENV === "test" ? "warn" : "info";
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[depth]";
  if (value instanceof Error) return serializeError(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = sensitiveKey.test(key) ? "[redacted]" : redact(inner, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 2_000) return `${value.slice(0, 2_000)}…`;
  return value;
}

function serializeError(error: Error): Fields {
  const withCode = error as Error & { code?: unknown; digest?: unknown };
  return {
    name: error.name,
    message: error.message,
    ...(withCode.code !== undefined ? { code: withCode.code } : {}),
    ...(withCode.digest !== undefined ? { digest: withCode.digest } : {}),
    ...(process.env.NODE_ENV !== "production" && error.stack ? { stack: error.stack.split("\n").slice(0, 8).join("\n") } : {}),
  };
}

function write(level: Level, scope: string | undefined, message: string, fields?: Fields) {
  if (levelOrder[level] < levelOrder[configuredLevel()]) return;
  const context = requestContext.getStore();
  const entry = {
    level,
    time: new Date().toISOString(),
    ...(scope ? { scope } : {}),
    msg: message,
    ...(context?.requestId ? { requestId: context.requestId } : {}),
    ...(context?.userId ? { userId: context.userId } : {}),
    ...(fields ? (redact(fields) as Fields) : {}),
  };
  const line =
    process.env.NODE_ENV === "production"
      ? JSON.stringify(entry)
      : `${entry.time.slice(11, 19)} ${level.toUpperCase().padEnd(5)} ${scope ? `[${scope}] ` : ""}${message}${
          fields ? ` ${JSON.stringify(redact(fields))}` : ""
        }`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export type Logger = {
  debug(message: string, fields?: Fields): void;
  info(message: string, fields?: Fields): void;
  warn(message: string, fields?: Fields): void;
  error(message: string, fields?: Fields): void;
  child(scope: string): Logger;
};

function createLogger(scope?: string): Logger {
  return {
    debug: (message, fields) => write("debug", scope, message, fields),
    info: (message, fields) => write("info", scope, message, fields),
    warn: (message, fields) => write("warn", scope, message, fields),
    error: (message, fields) => write("error", scope, message, fields),
    child: (child) => createLogger(scope ? `${scope}.${child}` : child),
  };
}

export const logger = createLogger();

/** Single funnel for unexpected errors (wire Sentry / OpenTelemetry exporters here). */
export function reportError(error: unknown, context: Fields = {}) {
  logger.error("unexpected error", { ...context, error: error instanceof Error ? error : String(error) });
}
