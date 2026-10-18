import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { devMailbox } from "@/server/notifications/providers";

export const metadata: Metadata = { title: "Dev mailbox", robots: { index: false } };

/**
 * Development-only inbox for the console email provider (verification and reset links,
 * order confirmations). 404 in production: these messages contain one-time tokens.
 */
async function Mailbox() {
  await connection();
  if (process.env.NODE_ENV !== "development") notFound();
  const messages = devMailbox();
  return (
    <main className="container-page py-12">
      <h1 className="display text-5xl">Dev mailbox</h1>
      <p className="mt-2 text-sm text-muted">Emails captured by the console provider in this server process (newest first).</p>
      {messages.length === 0 ? <p className="mt-10 text-sm">No emails yet.</p> : null}
      <div className="mt-10 space-y-10">
        {messages.map((message) => (
          <article key={message.id} className="border border-line bg-canvas">
            <header className="border-b border-line px-5 py-3 text-xs">
              <p>
                <strong>{message.subject}</strong> · to {message.to} · {new Date(message.sentAt).toLocaleString("en-IN")}
              </p>
            </header>
            <iframe title={message.subject} srcDoc={message.html} sandbox="" className="h-[520px] w-full" />
          </article>
        ))}
      </div>
    </main>
  );
}

export default function DevMailboxPage() {
  return (
    <Suspense fallback={null}>
      <Mailbox />
    </Suspense>
  );
}
