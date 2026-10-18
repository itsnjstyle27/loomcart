import { z } from "zod";

/**
 * Typed application errors. Services throw these; transport adapters (route handlers, server
 * actions) map them to HTTP responses or form state. Anything that is not an AppError is an
 * unexpected failure: it is logged with full detail and surfaced to clients as a generic 500.
 */
export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PAYMENT_ERROR"
  | "INVENTORY_ERROR"
  | "RECOMMENDATION_ERROR"
  | "INTERNAL_ERROR";

export type FieldErrors = Record<string, string[]>;

export abstract class AppError extends Error {
  abstract readonly code: ErrorCode;
  abstract readonly status: number;
  /** Safe to show to the client. Internal errors override this to false. */
  readonly expose: boolean = true;
  readonly details?: Record<string, unknown>;

  constructor(message: string, details?: Record<string, unknown>, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  readonly code = "VALIDATION_ERROR" as const;
  readonly status = 422;
  readonly fieldErrors: FieldErrors;

  constructor(message = "Some details need your attention.", fieldErrors: FieldErrors = {}) {
    super(message, { fieldErrors });
    this.fieldErrors = fieldErrors;
  }

  static fromZod(error: z.ZodError, message?: string): ValidationError {
    const fieldErrors: FieldErrors = {};
    for (const issue of error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return new ValidationError(message, fieldErrors);
  }
}

export class UnauthorizedError extends AppError {
  readonly code = "UNAUTHORIZED" as const;
  readonly status = 401;
  constructor(message = "Please sign in to continue.") {
    super(message);
  }
}

export class ForbiddenError extends AppError {
  readonly code = "FORBIDDEN" as const;
  readonly status = 403;
  constructor(message = "You do not have access to this resource.") {
    super(message);
  }
}

export class NotFoundError extends AppError {
  readonly code = "NOT_FOUND" as const;
  readonly status = 404;
  constructor(resource = "Resource") {
    super(`${resource} not found.`);
  }
}

export class ConflictError extends AppError {
  readonly code = "CONFLICT" as const;
  readonly status = 409;
}

export class RateLimitError extends AppError {
  readonly code = "RATE_LIMITED" as const;
  readonly status = 429;
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, message = "Too many attempts. Please wait a moment and try again.") {
    super(message, { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class PaymentError extends AppError {
  readonly code = "PAYMENT_ERROR" as const;
  readonly status = 402;
}

export type UnavailableLine = { variantId: string; requested: number; available: number };

export class InventoryError extends AppError {
  readonly code = "INVENTORY_ERROR" as const;
  readonly status = 409;
  readonly lines: UnavailableLine[];
  constructor(lines: UnavailableLine[], message = "Some items are no longer available in the quantity requested.") {
    super(message, { lines });
    this.lines = lines;
  }
}

export class RecommendationError extends AppError {
  readonly code = "RECOMMENDATION_ERROR" as const;
  readonly status = 500;
  override readonly expose = false;
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Narrow unknown → Error for logging without losing non-Error throwables. */
export function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(typeof error === "string" ? error : "Non-error value thrown");
}
