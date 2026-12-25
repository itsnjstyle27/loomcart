import { z } from "zod";

/**
 * Server environment, validated once on first use (not at import, so `next build` and unit
 * tests that never touch a given integration do not need every variable).
 *
 * Nothing in here is `NEXT_PUBLIC_`: the Razorpay key id reaches the browser only through the
 * create-payment API response, and every secret stays server-side.
 */
const placeholder = /^(replace|change|todo|xxx)/i;
const secret = (name: string) =>
  z
    .string()
    .min(32, `${name} must be at least 32 characters`)
    .refine((value) => !placeholder.test(value), `${name} still has its placeholder value`);

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

const flag = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((value) => value === "true" || value === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: optionalString,
  CACHE_DRIVER: z.enum(["redis", "memory"]).optional(),
  AUTH_SECRET: secret("AUTH_SECRET"),
  PAYMENT_PROVIDER: z.enum(["razorpay", "mock"]).optional(),
  RAZORPAY_KEY_ID: optionalString,
  RAZORPAY_KEY_SECRET: optionalString,
  RAZORPAY_WEBHOOK_SECRET: optionalString,
  MOCK_PAYMENT_SECRET: optionalString,
  /** The mock gateway signs any payment. It is refused in production unless explicitly allowed (E2E runs). */
  UNSAFE_ALLOW_MOCK_PAYMENTS: flag,
  EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z.string().default("LoomCart <orders@loomcart.test>"),
  STORAGE_PROVIDER: z.enum(["local"]).default("local"),
  /** Local storage root for uploaded media (mount a persistent volume here in containers). */
  UPLOAD_DIR: z.string().default(".local/uploads"),
  CRON_SECRET: optionalString,
  JOB_SCHEDULER: z.enum(["inline", "external"]).default("inline"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type ServerEnv = z.infer<typeof schema> & {
  paymentProvider: "razorpay" | "mock";
  cacheDriver: "redis" | "memory";
  isProduction: boolean;
};

let cached: ServerEnv | undefined;

export function getEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`Invalid server environment:\n${issues}`);
  }
  const env = parsed.data;
  const isProduction = env.NODE_ENV === "production";

  const hasRazorpay = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  const paymentProvider = env.PAYMENT_PROVIDER ?? (hasRazorpay ? "razorpay" : "mock");
  if (paymentProvider === "razorpay" && !hasRazorpay) {
    throw new Error("PAYMENT_PROVIDER=razorpay requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.");
  }
  if (paymentProvider === "mock") {
    if (isProduction && !env.UNSAFE_ALLOW_MOCK_PAYMENTS) {
      throw new Error("The mock payment gateway is disabled in production. Configure Razorpay.");
    }
    if (!env.MOCK_PAYMENT_SECRET || env.MOCK_PAYMENT_SECRET.length < 32) {
      throw new Error("PAYMENT_PROVIDER=mock requires MOCK_PAYMENT_SECRET (32+ characters).");
    }
  }

  const cacheDriver = env.CACHE_DRIVER ?? (env.REDIS_URL ? "redis" : "memory");
  if (cacheDriver === "redis" && !env.REDIS_URL) throw new Error("CACHE_DRIVER=redis requires REDIS_URL.");
  if (isProduction && cacheDriver === "memory" && env.CACHE_DRIVER !== "memory") {
    throw new Error("Production requires REDIS_URL (or an explicit CACHE_DRIVER=memory for a single instance).");
  }

  cached = { ...env, paymentProvider, cacheDriver, isProduction };
  return cached;
}

/** Absolute link for emails. */
export function appUrl(path: string): string {
  return new URL(path, process.env.APP_URL ?? "http://localhost:3000").toString();
}
