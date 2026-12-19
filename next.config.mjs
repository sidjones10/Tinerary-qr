/**
 * Story 105: never indexed. The same list as NOINDEX_ROUTES in lib/seo.ts
 * (a test keeps them in step): a plan's share link, the start flow, sign-in,
 * settings, the signed-in home, alerts, admin, and the save and steal flows.
 */
const NOINDEX_SOURCES = [
  "/p/:token([0-9a-fA-F]{32})",
  "/start",
  "/start/:path*",
  "/auth",
  "/auth/:path*",
  "/settings",
  "/settings/:path*",
  "/dashboard",
  "/dashboard/:path*",
  "/notifications",
  "/notifications/:path*",
  "/admin",
  "/admin/:path*",
  "/save/:path*",
  "/steal/:path*",
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Put the title, description and og/twitter tags in <head> of the first
  // HTML for every fetcher, not only the link-preview bots Next recognises.
  // Otherwise an unrecognised crawler gets them streamed into <body>.
  htmlLimitedBots: /.*/,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self), interest-cohort=()",
          },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://db.onlinewebfonts.com",
              "font-src 'self' https://fonts.gstatic.com https://db.onlinewebfonts.com",
              "img-src 'self' data: blob: https://*.supabase.co https://*.supabase.in",
              "connect-src 'self' https://*.supabase.co https://*.supabase.in wss://*.supabase.co",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
            ].join("; "),
          },
        ],
      },
      ...NOINDEX_SOURCES.map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      })),
    ]
  },
}

export default nextConfig
