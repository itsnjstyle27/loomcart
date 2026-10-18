"use client";

import { useActionState } from "react";
import { resetPersonalizationAction } from "@/actions/auth";
import type { FormState } from "@/actions/form-state";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/field";

export function ResetPersonalization() {
  const [state, action, pending] = useActionState<FormState>(resetPersonalizationAction, { status: "idle" });
  return (
    <form action={action} className="space-y-4">
      {state.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state.status === "error" ? <FormAlert>{state.message}</FormAlert> : null}
      <Button type="submit" variant="outline" loading={pending}>
        Reset my recommendations
      </Button>
    </form>
  );
}
