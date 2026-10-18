import { isAppError, RateLimitError, ValidationError, type FieldErrors } from "@/server/errors";
import { reportError } from "@/server/observability/logger";

/**
 * Shared result shape for Server Action forms (useActionState). Typed AppErrors become
 * friendly messages and field errors; anything unexpected is logged and shown generically.
 */
export type FormState<V extends Record<string, string> = Record<string, string>> =
  | { status: "idle"; values?: Partial<V> }
  | { status: "success"; message?: string; values?: Partial<V> }
  | { status: "error"; message: string; fieldErrors?: FieldErrors; values?: Partial<V> };

export function errorState<V extends Record<string, string>>(error: unknown, values?: Partial<V>): FormState<V> {
  if (error instanceof ValidationError) return { status: "error", message: error.message, fieldErrors: error.fieldErrors, values };
  if (error instanceof RateLimitError) return { status: "error", message: error.message, values };
  if (isAppError(error) && error.expose) return { status: "error", message: error.message, values };
  reportError(error, { surface: "server-action" });
  return { status: "error", message: "Something went wrong. Please try again.", values };
}

/** Echo safe text fields back into the form after a failed submit (never passwords). */
export function echo<K extends string>(formData: FormData, keys: readonly K[]): Partial<Record<K, string>> {
  const values: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value = formData.get(key);
    if (typeof value === "string") values[key] = value.slice(0, 500);
  }
  return values;
}
