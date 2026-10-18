"use client";

import Link from "next/link";
import { useActionState, useState, useSyncExternalStore } from "react";
import { Eye, EyeOff } from "lucide-react";
import { loginAction, registerAction, forgotPasswordAction, resetPasswordAction, type AuthFormState } from "@/actions/auth";
import type { FormState } from "@/actions/form-state";
import { readGuestWishlist } from "@/components/shop/shop-store";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input } from "@/components/ui/field";
import { PASSWORD_MIN } from "@/shared/schemas/auth";

function PasswordInput({ id, name, autoComplete, invalid }: { id: string; name: string; autoComplete: string; invalid?: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input id={id} name={name} type={visible ? "text" : "password"} autoComplete={autoComplete} required maxLength={128} aria-invalid={invalid} className="pr-11" />
      <button type="button" onClick={() => setVisible((value) => !value)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted hover:text-ink" aria-label={visible ? "Hide password" : "Show password"}>
        {visible ? <EyeOff className="size-4" strokeWidth={1.5} /> : <Eye className="size-4" strokeWidth={1.5} />}
      </button>
    </div>
  );
}

/** Guest wishlist ids ride along with sign-in so they merge into the account server-side. */
const noSubscribe = () => () => undefined;

function GuestWishlistField() {
  // localStorage is browser-only: "[]" on the server, the real ids after hydration.
  const value = useSyncExternalStore(noSubscribe, () => JSON.stringify(readGuestWishlist()), () => "[]");
  return <input type="hidden" name="guestWishlist" value={value} />;
}

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(loginAction, { status: "idle" });
  const errors = state.status === "error" ? state.fieldErrors ?? {} : {};
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <GuestWishlistField />
      {notice ? <FormAlert tone="success">{notice}</FormAlert> : null}
      {state.status === "error" ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="email" label="Email" error={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} aria-invalid={Boolean(errors.email)} />
      </Field>
      <Field id="password" label="Password" error={errors.password}>
        <PasswordInput id="password" name="password" autoComplete="current-password" invalid={Boolean(errors.password)} />
      </Field>
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-xs underline underline-offset-4">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        Sign in
      </Button>
    </form>
  );
}

export function RegisterForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(registerAction, { status: "idle" });
  const errors = state.status === "error" ? state.fieldErrors ?? {} : {};
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <GuestWishlistField />
      {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="name" label="Full name" error={errors.name}>
        <Input id="name" name="name" autoComplete="name" required maxLength={120} defaultValue={state.values?.name} aria-invalid={Boolean(errors.name)} />
      </Field>
      <Field id="email" label="Email" error={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} aria-invalid={Boolean(errors.email)} />
      </Field>
      <Field id="password" label="Password" error={errors.password} hint={`At least ${PASSWORD_MIN} characters. A short phrase works well.`}>
        <PasswordInput id="password" name="password" autoComplete="new-password" invalid={Boolean(errors.password)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        Create account
      </Button>
      <p className="text-xs leading-relaxed text-muted">By creating an account you agree to our terms and privacy notice. We use what you browse and buy to personalise your storefront; you can reset that any time.</p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(forgotPasswordAction, { status: "idle" });
  if (state.status === "success") return <FormAlert tone="success">{state.message}</FormAlert>;
  return (
    <form action={action} className="space-y-5" noValidate>
      {state.status === "error" ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="email" label="Email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        Send reset link
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(resetPasswordAction, { status: "idle" });
  const errors = state.status === "error" ? state.fieldErrors ?? {} : {};
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="token" value={token} />
      {state.status === "error" && !errors.password && !errors.confirmPassword ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="password" label="New password" error={errors.password} hint={`At least ${PASSWORD_MIN} characters.`}>
        <PasswordInput id="password" name="password" autoComplete="new-password" invalid={Boolean(errors.password)} />
      </Field>
      <Field id="confirmPassword" label="Confirm new password" error={errors.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" invalid={Boolean(errors.confirmPassword)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        Set new password
      </Button>
    </form>
  );
}
