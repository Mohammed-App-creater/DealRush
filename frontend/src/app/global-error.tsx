"use client";

// Last resort: replaces the root layout when it fails, so it carries its own <html> and plain styles.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#f1f0fb", color: "#1c1b3a", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 420, padding: 32, textAlign: "center", background: "#fff", borderRadius: 20 }}>
          <h1 style={{ fontSize: 24, margin: 0 }}>DealRush could not load</h1>
          <p style={{ fontSize: 14, lineHeight: 1.6, color: "#5a5878" }}>Something went wrong while starting the page. Please try again.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ height: 44, padding: "0 20px", border: 0, borderRadius: 10, background: "#4f46e5", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
