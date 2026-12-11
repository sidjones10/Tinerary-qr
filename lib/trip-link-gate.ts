/**
 * Slows down guessing of /p/ links.
 *
 * The proxy asks the database before it answers /p/<anything>. An address
 * that has tried 20 links leading nowhere inside ten minutes is turned away,
 * for every link, until the ten minutes are over (see trip_link_gate in
 * supabase/migrations/105_private_links.sql). Opening real links is never
 * counted, so people passing a link around one wifi network are not caught.
 *
 * Server only: it uses the service key, because a visitor who could call the
 * gate could spend someone else's tries.
 */

const LINK_PATH = /^\/p\/([^/]+)\/?$/

/** How long a turned-away address waits, in seconds. Matches the database's window. */
export const LINK_RETRY_SECONDS = 600

/** The `<slug>` of a /p/<slug> path, lowercased, or null for any other path. */
export function linkSlug(path: string): string | null {
  const match = LINK_PATH.exec(path)
  if (!match) return null
  let slug = match[1]
  try {
    slug = decodeURIComponent(slug)
  } catch {
    // Not valid encoding: counted as it came.
  }
  return slug.toLowerCase().slice(0, 80)
}

/** The visitor's address as the host reports it. */
export function visitorIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim()
  if (real) return real
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return forwarded || "unknown"
}

/** What is stored in place of the address: its SHA-256, in hex. */
export async function linkKey(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tinerary-link:${ip}`))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

/**
 * False when this visitor has to wait. True otherwise, and also whenever the
 * question could not be asked (no key configured, the database slow or down):
 * a broken counter must not take every shared link down with it.
 */
export async function tripLinkAllowed(headers: Headers, slug: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return true
  try {
    const res = await fetcher(`${url.replace(/\/$/, "")}/rest/v1/rpc/trip_link_gate`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ p_key: await linkKey(visitorIp(headers)), p_slug: slug }),
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    })
    if (!res.ok) return true
    return (await res.json()) !== false
  } catch {
    return true
  }
}

/** The page a turned-away visitor gets, with status 429. */
export function tooManyTriesResponse(): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>too many tries · tinerary</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #fff; color: #1a1a1a; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 22rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.5rem; margin: 0 0 0.75rem; }
  p { margin: 0 0 1.5rem; line-height: 1.5; color: #555; }
  a { color: inherit; }
  @media (prefers-color-scheme: dark) { body { background: #111; color: #f2f2f2; } p { color: #aaa; } }
</style>
</head>
<body>
<main>
  <h1>too many tries</h1>
  <p>too many links that lead nowhere were opened from your network. wait ten minutes, then open your link again.</p>
  <a href="/">go to tinerary</a>
</main>
</body>
</html>`
  return new Response(html, {
    status: 429,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "retry-after": String(LINK_RETRY_SECONDS),
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  })
}
