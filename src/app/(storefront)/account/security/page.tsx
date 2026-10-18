import type { Metadata } from "next";
import { Suspense } from "react";
import { Monitor } from "lucide-react";
import { requireUserPage, getSession } from "@/server/auth/session";
import { listSessions } from "@/server/auth/auth.service";
import { revokeOtherSessionsAction, revokeSessionAction } from "@/actions/auth";
import { AccountHeading, AccountSkeleton } from "@/components/account/account-ui";
import { ChangePasswordForm } from "@/components/account/account-forms";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Security", robots: { index: false } };

function describeAgent(agent: string | null): string {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const os = /Windows/.test(agent) ? "Windows" : /Mac OS X/.test(agent) ? "macOS" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Linux/.test(agent) ? "Linux" : "";
  return `${browser}${os ? ` on ${os}` : ""}`;
}

async function Security() {
  const user = await requireUserPage("/account/security");
  const [session, sessions] = await Promise.all([getSession(), listSessions(user.id)]);
  return (
    <>
      <AccountHeading title="Security" />
      <section className="max-w-md">
        <h2 className="mb-5 text-xs font-medium tracking-[0.14em] uppercase">Change password</h2>
        <ChangePasswordForm />
      </section>
      <section className="mt-16">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xs font-medium tracking-[0.14em] uppercase">Signed-in devices</h2>
          {sessions.length > 1 ? (
            <form action={revokeOtherSessionsAction}>
              <button type="submit" className="text-xs underline underline-offset-4">
                Sign out everywhere else
              </button>
            </form>
          ) : null}
        </div>
        <ul className="divide-y divide-line border-y border-line">
          {sessions.map((item) => (
            <li key={item.id} className="flex items-center gap-4 py-4 text-sm">
              <Monitor className="size-5 shrink-0 text-muted" strokeWidth={1.25} />
              <div className="flex-1">
                <p>
                  {describeAgent(item.userAgent)} {item.id === session?.sessionId ? <span className="ml-1 text-xs text-success">· This device</span> : null}
                </p>
                <p className="text-xs text-muted">
                  Signed in {formatDateTime(item.createdAt)} · last active {formatDateTime(item.lastSeenAt)}
                </p>
              </div>
              {item.id !== session?.sessionId ? (
                <form action={revokeSessionAction.bind(null, item.id)}>
                  <button type="submit" className="text-xs underline underline-offset-4">
                    Sign out
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function SecurityPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <Security />
    </Suspense>
  );
}
