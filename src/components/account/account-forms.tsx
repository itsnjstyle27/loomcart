"use client";

import { useActionState, useEffect, useRef } from "react";
import { changePasswordAction, updateProfileAction } from "@/actions/auth";
import type { FormState } from "@/actions/form-state";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input } from "@/components/ui/field";
import { PASSWORD_MIN } from "@/shared/schemas/auth";

export function ProfileForm({ name, email, verified }: { name: string; email: string; verified: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateProfileAction, { status: "idle" });
  const errors = state.status === "error" ? state.fieldErrors ?? {} : {};
  return (
    <form action={action} className="max-w-md space-y-5">
      {state.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state.status === "error" && !errors.name ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="name" label="Full name" error={errors.name}>
        <Input id="name" name="name" defaultValue={state.values?.name ?? name} autoComplete="name" maxLength={120} required />
      </Field>
      <Field id="email" label="Email" hint={verified ? "Confirmed" : "Not confirmed yet"}>
        <Input id="email" value={email} disabled readOnly />
      </Field>
      <Button type="submit" loading={pending}>
        Save changes
      </Button>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(changePasswordAction, { status: "idle" });
  const form = useRef<HTMLFormElement>(null);
  const errors = state.status === "error" ? state.fieldErrors ?? {} : {};
  useEffect(() => {
    if (state.status === "success") form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className="space-y-5">
      {state.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="currentPassword" label="Current password" error={errors.currentPassword}>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required />
      </Field>
      <Field id="newPassword" label="New password" error={errors.newPassword} hint={`At least ${PASSWORD_MIN} characters.`}>
        <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required />
      </Field>
      <Field id="confirmPassword" label="Confirm new password" error={errors.confirmPassword}>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required />
      </Field>
      <Button type="submit" loading={pending}>
        Update password
      </Button>
    </form>
  );
}
