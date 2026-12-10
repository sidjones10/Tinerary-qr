"use client"

/**
 * Last-resort error boundary.
 *
 * Catches errors thrown in the root layout itself, where no provider,
 * stylesheet, or component from the app is guaranteed to have loaded. It
 * replaces the entire document, so it must render its own <html>/<body>
 * and must not import anything that could itself be the thing that broke.
 * Styles are inline for the same reason; the colours are the brand tokens
 * from lib/brand.ts, which is plain constants.
 */
import { BRAND_GRADIENT, BRAND_INK, BRAND_MUTED, BRAND_TINT } from "@/lib/brand"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "white",
          color: BRAND_INK,
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        }}
      >
        <div style={{ maxWidth: "28rem", textAlign: "center" }}>
          <div
            style={{
              width: 56,
              height: 56,
              margin: "0 auto",
              borderRadius: "9999px",
              background: BRAND_TINT,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 700,
            }}
            aria-hidden="true"
          >
            !
          </div>

          <h1 style={{ marginTop: 24, fontSize: 24, fontWeight: 700 }}>
            tinerary couldn&rsquo;t load
          </h1>
          <p style={{ marginTop: 8, fontSize: 14, lineHeight: 1.6, color: BRAND_MUTED }}>
            something failed before the app could start. reloading usually
            fixes it.
          </p>

          {error.digest && (
            <p
              style={{
                marginTop: 12,
                fontSize: 12,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                color: BRAND_MUTED,
              }}
            >
              reference: {error.digest}
            </p>
          )}

          <button
            onClick={reset}
            style={{
              marginTop: 28,
              minHeight: 48,
              padding: "10px 28px",
              fontSize: 16,
              fontWeight: 700,
              color: BRAND_INK,
              background: BRAND_GRADIENT,
              border: "none",
              borderRadius: 9999,
              cursor: "pointer",
            }}
          >
            reload
          </button>
        </div>
      </body>
    </html>
  )
}
