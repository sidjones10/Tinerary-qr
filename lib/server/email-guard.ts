import { visitorIp } from "@/lib/trip-link-gate"
import { hasScatteredDots, isTextGateway } from "@/lib/throwaway-email"

/**
 * Turns away fake sign-ups before an account is made or an email is sent.
 *
 * From 20 to 23 Dec 2026 a script typed strangers' addresses into the "steal"
 * step, about ten a day, and each one got a sign-in email from us. Every one
 * we could trace came through Tor, on a new exit each time, so a limit per
 * address never saw it twice. This asks two questions instead: is the visitor
 * on a Tor exit, and does the address look machine-made?
 *
 * Someone on Tor can still read every plan. They can't make us email anyone.
 */

export type EmailBlock = "network" | "dots" | "email"

/** Tor's own list first; FireHOL's copy of it, on GitHub, when Tor's is down. */
export const TOR_EXIT_LISTS = [
  "https://check.torproject.org/torbulkexitlist",
  "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/tor_exits.ipset",
]

const FRESH_MS = 60 * 60 * 1000
/** After a failed fetch, how long before asking again. */
const RETRY_MS = 5 * 60 * 1000
/** Tor has well over a thousand exits. Far fewer means we were sent something else. */
const FEWEST_EXITS = 200
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/

let exits: Set<string> = new Set()
let askAgainAt = 0
let asking: Promise<void> | null = null

/** The addresses in a list, one to a line. Null when it doesn't look like the list. */
export function parseExitList(text: string): Set<string> | null {
  const found = new Set(text.split("\n").map((line) => line.trim()).filter((line) => IPV4.test(line)))
  return found.size >= FEWEST_EXITS ? found : null
}

async function refresh(fetcher: typeof fetch): Promise<void> {
  for (const url of TOR_EXIT_LISTS) {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(2000), cache: "no-store" })
      const found = res.ok ? parseExitList(await res.text()) : null
      if (found) {
        exits = found
        askAgainAt = Date.now() + FRESH_MS
        return
      }
    } catch {
      // Try the next one.
    }
  }
  // Keep the last good list. With none, everyone is let through: a list being
  // down must not stop real people signing up.
  askAgainAt = Date.now() + RETRY_MS
  console.error("[email-guard] could not load the Tor exit list")
}

export async function isTorExit(ip: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (Date.now() >= askAgainAt) {
    asking ??= refresh(fetcher).finally(() => {
      asking = null
    })
    await asking
  }
  return exits.has(ip.replace(/^::ffff:/i, ""))
}

/** Why this request may not make an account or send an email, or null when it may. */
export async function emailBlock(request: Request, email?: string | null): Promise<EmailBlock | null> {
  const block = (await isTorExit(visitorIp(request.headers))) ? "network" : !email ? null : isTextGateway(email) ? "email" : hasScatteredDots(email) ? "dots" : null
  // Never the address: just that it happened, and why.
  if (block) console.warn(`[email-guard] turned away: ${block} ${new URL(request.url).pathname}`)
  return block
}

/** Tests only: forget the list. */
export function resetExitList() {
  exits = new Set()
  askAgainAt = 0
  asking = null
}
