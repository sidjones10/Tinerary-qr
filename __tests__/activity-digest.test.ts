/**
 * Story 44: activity goes in one digest, not one email each.
 *
 * - likes and follows send no email at all;
 * - answers and comments on your plan go out once a day per plan, in the
 *   evening, as one line ("3 people are in, 1 can't. 2 new comments.");
 * - a direct reply to your comment may be emailed at once (the hourly cap
 *   lives in the database, see activity-digest-db.test.ts);
 * - both can be switched off in settings, which list only these.
 *
 * Nothing here sends email: the runner is given a fake sender.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  digestLine,
  emailPrefs,
  digestTimeZone,
  replyRecipient,
  runActivityDigest,
  type DigestDeps,
  type DigestItem,
} from "@/lib/activity-digest"
import { renderActivityDigestEmail, renderCommentReplyEmail } from "@/lib/activity-emails"

describe("digestLine", () => {
  it("says what happened in one plain line", () => {
    expect(digestLine({ going: 3, maybe: 0, cant: 1, comments: 2 })).toBe("3 people are in, 1 can't. 2 new comments.")
  })

  it("uses singulars and leaves out what didn't happen", () => {
    expect(digestLine({ going: 1, maybe: 0, cant: 0, comments: 0 })).toBe("1 person is in.")
    expect(digestLine({ going: 0, maybe: 2, cant: 0, comments: 1 })).toBe("2 people said maybe. 1 new comment.")
    expect(digestLine({ going: 0, maybe: 0, cant: 0, comments: 4 })).toBe("4 new comments.")
    expect(digestLine({ going: 2, maybe: 1, cant: 3, comments: 0 })).toBe("2 people are in, 1 maybe, 3 can't.")
  })

  it("is empty on a day with no activity", () => {
    expect(digestLine({ going: 0, maybe: 0, cant: 0, comments: 0 })).toBeNull()
  })
})

describe("emailPrefs", () => {
  it("has both activity emails on until switched off", () => {
    expect(emailPrefs(null)).toEqual({ email: true, dailyDigest: true, commentReplies: true })
    expect(emailPrefs({ dailyDigest: false })).toEqual({ email: true, dailyDigest: false, commentReplies: true })
    expect(emailPrefs({ email: false })).toMatchObject({ dailyDigest: false, commentReplies: false })
  })
})

describe("digestTimeZone", () => {
  it("uses the zone the person picked, then the plan's, then the default", () => {
    expect(digestTimeZone({ version: 2, timeZone: "eastern" }, "America/Chicago")).toBe("America/New_York")
    expect(digestTimeZone(null, "America/Chicago")).toBe("America/Chicago")
    expect(digestTimeZone(null, null)).toBe("America/Chicago")
  })
})

describe("replyRecipient", () => {
  it("is the author of the comment being replied to", () => {
    expect(replyRecipient({ userId: "a", parentAuthorId: "b" })).toBe("b")
  })
  it("is nobody for a top-level comment or a reply to yourself", () => {
    expect(replyRecipient({ userId: "a", parentAuthorId: null })).toBeNull()
    expect(replyRecipient({ userId: "a", parentAuthorId: "a" })).toBeNull()
  })
})

describe("the emails", () => {
  it("digest: lowercase subject, no emoji, the line, a /p/ link and a plain-text version", () => {
    const email = renderActivityDigestEmail({
      name: "Sid",
      title: "Austin Weekend",
      line: "3 people are in, 1 can't. 2 new comments.",
      url: "https://www.tinerary.com/p/austin-weekend",
      settingsUrl: "https://www.tinerary.com/settings?tab=notifications",
    })
    expect(email.subject).toBe("today on Austin Weekend")
    expect(email.subject).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(email.html).toContain("3 people are in, 1 can&#39;t. 2 new comments.")
    expect(email.html).toContain("https://www.tinerary.com/p/austin-weekend")
    expect(email.html).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(email.text).toContain("3 people are in, 1 can't. 2 new comments.")
    expect(email.text).toContain("https://www.tinerary.com/p/austin-weekend")
    expect(email.text).toContain("settings")
  })

  it("digest: a title with & is escaped once, not twice", () => {
    const email = renderActivityDigestEmail({ name: null, title: "Tom & Jerry's", line: "1 new comment.", url: "https://www.tinerary.com/p/x" })
    expect(email.html).not.toContain("&amp;amp;")
    expect(email.text).toContain("today on Tom & Jerry's")
  })

  it("reply: says who replied, shows the reply as typed", () => {
    const email = renderCommentReplyEmail({
      name: "Maya",
      replierName: "Dani",
      title: "Austin Weekend",
      reply: "<b>7pm</b> works",
      url: "https://www.tinerary.com/p/austin-weekend",
      settingsUrl: "https://www.tinerary.com/settings?tab=notifications",
    })
    expect(email.subject).toBe("Dani replied to your comment on Austin Weekend")
    expect(email.html).toContain("&lt;b&gt;7pm&lt;/b&gt; works")
    expect(email.text).toContain("<b>7pm</b> works")
  })
})

// ── the runner ────────────────────────────────────────────────────────
const NOW = new Date("2026-12-12T01:00:00Z") // 7pm 11 Dec in San Antonio

function item(over: Partial<DigestItem> = {}): DigestItem {
  return {
    itineraryId: "plan-1",
    ownerId: "owner-1",
    title: "austin weekend",
    slug: "austin-weekend",
    timezone: "America/Chicago",
    windowStart: "2026-12-11T01:00:00Z",
    going: 3,
    maybe: 0,
    cant: 1,
    comments: 2,
    ...over,
  }
}

function deps(over: Partial<DigestDeps> = {}) {
  const sent: Array<Record<string, unknown>> = []
  const claims: Array<[string, string]> = []
  const released: Array<[string, string]> = []
  const d: DigestDeps = {
    items: async () => [item()],
    owner: async () => ({ email: "sid@example.com", name: "sid", notificationPrefs: {}, languagePrefs: null }),
    isSuppressed: async () => false,
    claim: async (c) => {
      claims.push([c.itineraryId, c.localDate])
      return true
    },
    release: async (i, day) => {
      released.push([i, day])
    },
    send: vi.fn(async (p) => {
      sent.push(p)
      return { success: true }
    }),
    ...over,
  }
  return { d, sent, claims, released }
}

describe("runActivityDigest", () => {
  it("sends one email per plan with activity, dated the owner's local day", async () => {
    const { d, sent, claims } = deps()
    const result = await runActivityDigest(d, NOW)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: "sid@example.com", line: "3 people are in, 1 can't. 2 new comments." })
    expect(String(sent[0].url)).toMatch(/\/p\/austin-weekend$/)
    expect(claims).toEqual([["plan-1", "2026-12-11"]])
    expect(result.sent).toBe(1)
  })

  it("sends nothing on a day with no activity", async () => {
    const { d, sent } = deps({ items: async () => [] })
    await runActivityDigest(d, NOW)
    expect(sent).toHaveLength(0)
  })

  it("respects the daily digest switch and the email switch", async () => {
    for (const prefs of [{ dailyDigest: false }, { email: false }]) {
      const { d, sent, claims } = deps({
        owner: async () => ({ email: "sid@example.com", name: "sid", notificationPrefs: prefs, languagePrefs: null }),
      })
      await runActivityDigest(d, NOW)
      expect(sent).toHaveLength(0)
      expect(claims).toHaveLength(0)
    }
  })

  it("never emails a bounced or complained address", async () => {
    const { d, sent } = deps({ isSuppressed: async () => true })
    await runActivityDigest(d, NOW)
    expect(sent).toHaveLength(0)
  })

  it("sends nothing when the day's digest already went out", async () => {
    const { d, sent } = deps({ claim: async () => false })
    await runActivityDigest(d, NOW)
    expect(sent).toHaveLength(0)
  })

  it("gives the day back when the send fails, so tomorrow covers it", async () => {
    const { d, released } = deps({ send: async () => ({ success: false, error: "nope" }) })
    const result = await runActivityDigest(d, NOW)
    expect(released).toEqual([["plan-1", "2026-12-11"]])
    expect(result.failed).toBe(1)
  })
})

// ── nothing else sends these emails any more ─────────────────────────
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.(ts|tsx)$/.test(name) ? [p] : []
  })
}

describe("one email per like, follow, comment or answer is gone", () => {
  const files = [...sourceFiles("app"), ...sourceFiles("lib"), ...sourceFiles("components")]

  it.each(["sendNewLikeEmail", "sendNewFollowerEmail", "sendNewCommentEmail", "sendRsvpNotificationEmail"])(
    "%s is not sent from anywhere",
    (fn) => {
      const users = files.filter((f) => readFileSync(f, "utf8").includes(fn))
      expect(users).toEqual([])
    },
  )

  it("the digest runs every evening", () => {
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8"))
    const cron = vercel.crons.find((c: { path: string }) => c.path === "/api/cron/activity-digest")
    expect(cron).toBeTruthy()
    // 01:00 UTC: 7pm central, 8pm eastern, 5pm pacific.
    expect(cron.schedule).toBe("0 1 * * *")
  })
})

describe("settings list exactly these activity emails", () => {
  const settings = readFileSync("components/notification-settings.tsx", "utf8")
  it("has a switch for the daily digest and for replies", () => {
    expect(settings).toContain('handleToggle("dailyDigest")')
    expect(settings).toContain('handleToggle("commentReplies")')
  })
  it("has no switches for emails that no longer exist", () => {
    for (const gone of ["newFollowers", "mentions", "personalizedRecs"]) {
      expect(settings).not.toContain(gone)
    }
  })
})
