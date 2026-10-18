"use client";

/** Last-resort boundary (root layout failed): plain HTML, no app dependencies. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-IN">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#f7f4ef", color: "#151413", fontFamily: "Georgia, serif", textAlign: "center" }}>
        <div>
          <h1 style={{ fontWeight: 400, fontSize: 44 }}>LoomCart is having a moment.</h1>
          <p style={{ fontFamily: "system-ui, sans-serif", fontSize: 14, color: "#7a746c" }}>Please try again shortly.{error.digest ? ` Reference ${error.digest}.` : ""}</p>
          <button onClick={() => reset()} style={{ marginTop: 24, padding: "12px 28px", background: "#151413", color: "#fff", border: 0, fontFamily: "system-ui, sans-serif", cursor: "pointer" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
