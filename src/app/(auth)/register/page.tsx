import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/auth-forms";
import { safeNextPath } from "@/shared/schemas/auth";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

export default function RegisterPage({ searchParams }: PageProps<"/register">) {
  return (
    <>
      <p className="eyebrow">Join LoomCart</p>
      <h1 className="display mt-3 text-5xl">Create an account</h1>
      <p className="mt-3 text-sm text-muted">Faster checkout, order tracking and a storefront tuned to you.</p>
      <div className="mt-10">
        <Suspense fallback={<div className="skeleton h-80" />}>
          {searchParams.then((params) => (
            <RegisterForm next={safeNextPath(typeof params.next === "string" ? params.next : undefined, "/account?welcome=1")} />
          ))}
        </Suspense>
      </div>
      <p className="mt-10 text-sm">
        Already have an account?{" "}
        <Link href="/login" className="underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </>
  );
}
