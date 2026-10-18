import { z } from "zod";

/** Client-safe validation contracts shared by forms and server actions. */
export const PASSWORD_MIN = 10;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Enter your email address.")
  .max(320)
  .pipe(z.email("Enter a valid email address."));

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(128, "Use at most 128 characters.");

export const nameSchema = z.string().trim().min(1, "Enter your name.").max(120);

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({
    token: z.string().min(20).max(128),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password you have not used here before.",
  });

export const profileSchema = z.object({ name: nameSchema });

/** Guest wishlist product ids carried into sign-in so they merge server-side. */
export const guestWishlistSchema = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (!value) return [] as string[];
    try {
      const parsed = z.array(z.uuid()).max(100).safeParse(JSON.parse(value));
      return parsed.success ? parsed.data : [];
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid wishlist payload" });
      return z.NEVER;
    }
  });

/** Only same-site relative paths are allowed as post-login destinations (no open redirects). */
export function safeNextPath(value: unknown, fallback = "/account"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (value.length > 512 || /[\r\n]/.test(value)) return fallback;
  return value;
}
