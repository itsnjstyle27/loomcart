/**
 * Typed fetch wrapper for the app's own JSON API. Errors come back as ApiError carrying the
 * server's safe message, code and field errors (see server/http/route.ts).
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly fieldErrors: Record<string, string[]> = {},
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Options = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal; keepalive?: boolean };

export async function apiFetch<T>(url: string, options: Options = {}): Promise<T> {
  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers: { accept: "application/json", ...(options.body !== undefined ? { "content-type": "application/json" } : {}), ...options.headers },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: "same-origin",
    signal: options.signal,
    keepalive: options.keepalive,
  });
  const text = await response.text();
  const payload: unknown = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = (payload as { error?: { message?: string; code?: string; fieldErrors?: Record<string, string[]>; details?: Record<string, unknown> } } | null)?.error;
    throw new ApiError(error?.message ?? "Something went wrong.", response.status, error?.code ?? "INTERNAL_ERROR", error?.fieldErrors, error?.details);
  }
  return payload as T;
}
