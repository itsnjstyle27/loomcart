"use server";

import type { Route } from "next";

import { redirect } from "next/navigation";
import { authenticate, register, requestPasswordReset, resetPassword, resendVerification, changePassword, updateProfile, revokeSession, revokeOtherSessions } from "@/server/auth/auth.service";
import { clearSessionCookie, readSessionToken, requestMeta, requireSession, requireUser } from "@/server/auth/session";
import { revokeSessionByToken } from "@/server/auth/session-store";
import { completeSignIn } from "@/server/identity/sign-in";
import { resetProfile } from "@/server/personalization/preference.service";
import { invalidateRecommendations } from "@/server/personalization/recommendation-cache";
import { guestWishlistSchema, safeNextPath } from "@/shared/schemas/auth";
import { errorState, echo, type FormState } from "@/actions/form-state";
import { refresh } from "next/cache";

/**
 * Authentication Server Actions. Each re-validates on the server (Server Actions are public
 * HTTP endpoints), Next.js checks the Origin header for CSRF, and redirects only go to
 * same-site paths (safeNextPath) to prevent open redirects.
 */
export type AuthFormState = FormState<{ email: string; name: string }>;

export async function loginAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const values = echo(formData, ["email"] as const);
  const next = safeNextPath(formData.get("next"), "/account");
  try {
    const meta = await requestMeta();
    const session = await authenticate({ email: formData.get("email"), password: formData.get("password") }, meta);
    const wishlist = guestWishlistSchema.safeParse(formData.get("guestWishlist") ?? undefined);
    await completeSignIn(session, { wishlistIds: wishlist.success ? wishlist.data : [] });
  } catch (error) {
    return errorState(error, values);
  }
  redirect(next as Route);
}

export async function registerAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const values = echo(formData, ["email", "name"] as const);
  const next = safeNextPath(formData.get("next"), "/account?welcome=1");
  try {
    const meta = await requestMeta();
    const session = await register({ name: formData.get("name"), email: formData.get("email"), password: formData.get("password") }, meta);
    const wishlist = guestWishlistSchema.safeParse(formData.get("guestWishlist") ?? undefined);
    await completeSignIn(session, { wishlistIds: wishlist.success ? wishlist.data : [] });
  } catch (error) {
    return errorState(error, values);
  }
  redirect(next as Route);
}

export async function logoutAction(): Promise<void> {
  await revokeSessionByToken(await readSessionToken());
  await clearSessionCookie();
  redirect("/");
}

export async function forgotPasswordAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    await requestPasswordReset({ email: formData.get("email") }, await requestMeta());
    return { status: "success", message: "If an account exists for that email, a reset link is on its way. It expires in 30 minutes." };
  } catch (error) {
    return errorState(error);
  }
}

export async function resetPasswordAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    await resetPassword({ token: formData.get("token"), password: formData.get("password"), confirmPassword: formData.get("confirmPassword") });
  } catch (error) {
    return errorState(error);
  }
  redirect("/login?reset=1");
}

export async function resendVerificationAction(): Promise<FormState> {
  try {
    const user = await requireUser();
    await resendVerification(user.id);
    return { status: "success", message: "We sent a new confirmation link." };
  } catch (error) {
    return errorState(error);
  }
}

export async function updateProfileAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await updateProfile(user.id, { name: formData.get("name") });
    refresh();
    return { status: "success", message: "Profile updated." };
  } catch (error) {
    return errorState(error, echo(formData, ["name"] as const));
  }
}

export async function changePasswordAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    const session = await requireSession();
    await changePassword(session.user.id, session.sessionId, {
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
    });
    return { status: "success", message: "Password changed. Other devices have been signed out." };
  } catch (error) {
    return errorState(error);
  }
}

export async function revokeSessionAction(sessionId: string): Promise<void> {
  const session = await requireSession();
  if (sessionId === session.sessionId) return;
  await revokeSession(session.user.id, sessionId);
  refresh();
}

export async function revokeOtherSessionsAction(): Promise<void> {
  const session = await requireSession();
  await revokeOtherSessions(session.user.id, session.sessionId);
  refresh();
}

export async function resetPersonalizationAction(): Promise<FormState> {
  try {
    const user = await requireUser();
    await resetProfile(user.id);
    await invalidateRecommendations({ userId: user.id, sessionId: null });
    refresh();
    return { status: "success", message: "Your recommendations have been reset. They will rebuild from what you do next." };
  } catch (error) {
    return errorState(error);
  }
}
