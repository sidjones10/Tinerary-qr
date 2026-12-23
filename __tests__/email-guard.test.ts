import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { isTorExit, parseExitList, resetExitList, TOR_EXIT_LISTS } from "@/lib/server/email-guard"
import { failureFrom, sendLinkErrorText } from "@/lib/send-link"
import { hasScatteredDots, isTextGateway } from "@/lib/throwaway-email"

const EXIT = "185.220.101.35"
const list = (first = EXIT) => [first, ...Array.from({ length: 300 }, (_, i) => `10.0.${i >> 8}.${i & 255}`)].join("\n")
const ok = (body: string) => new Response(body, { status: 200 })

beforeEach(() => {
  resetExitList()
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("the Tor exit list", () => {
  it("knows an exit from an ordinary visitor, and asks once an hour, not once a visit", async () => {
    const fetcher = vi.fn(async () => ok(list()))
    expect(await isTorExit(EXIT, fetcher)).toBe(true)
    expect(await isTorExit(`::ffff:${EXIT}`, fetcher)).toBe(true)
    expect(await isTorExit("72.180.1.1", fetcher)).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it("uses the copy when Tor's own list is down", async () => {
    const fetcher = vi.fn(async (url: unknown) => (url === TOR_EXIT_LISTS[0] ? new Response("", { status: 503 }) : ok(`# tor_exits\n#\n${list()}`)))
    expect(await isTorExit(EXIT, fetcher as typeof fetch)).toBe(true)
  })

  it("lets everyone through when no list can be read, without asking on every request", async () => {
    const fetcher = vi.fn(async () => {
      throw new Error("down")
    })
    expect(await isTorExit(EXIT, fetcher)).toBe(false)
    expect(await isTorExit(EXIT, fetcher)).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(TOR_EXIT_LISTS.length)
  })

  it("an error page is not a list", () => {
    expect(parseExitList("<html>rate limited</html>")).toBeNull()
    expect(parseExitList(`${EXIT}\n`)).toBeNull()
  })
})

describe("addresses typed by scripts", () => {
  it("catches scattered dots", () => {
    for (const bad of ["j.a.n.e.d.oe@gmail.com", "ja.ne..doe@gmail.com", "c.h.a.n.72+x@googlemail.com"]) expect(hasScatteredDots(bad), bad).toBe(true)
  })

  it("leaves people's addresses alone", () => {
    for (const fine of ["sam.mcallister@gmail.com", "mary.jane.w.smith@gmail.com", "a.b.c.d.e.f@company.com", "sid@gmail.com"]) expect(hasScatteredDots(fine), fine).toBe(false)
  })

  it("catches a phone company's email-to-text address", () => {
    expect(isTextGateway("2105550100@txt.att.net")).toBe(true)
    expect(isTextGateway("someone@att.net")).toBe(false)
  })
})

describe("where it runs", () => {
  it("every route that emails or stores a typed address asks first", () => {
    const routes: [string, string][] = [
      ["app/api/auth/continue/route.ts", "admin.createUser("],
      ["app/api/start/send-link/route.ts", "admin.createUser("],
      ["app/api/auth/sign-in-link/route.ts", ".generateLink("],
      ["app/api/auth/signup/route.ts", ".signUp("],
      ["app/api/auth/reset-password/route.ts", "await sendPasswordReset("],
      ["app/api/auth/send-welcome/route.ts", "await sendWelcomeEmail("],
      ["app/api/founders-list/route.ts", ".insert("],
      ["app/api/beta-waitlist/route.ts", ".insert("],
    ]
    for (const [file, act] of routes) {
      const text = readFileSync(file, "utf8")
      const guard = text.indexOf("await emailBlock(")
      expect(guard, file).toBeGreaterThan(0)
      expect(guard, file).toBeLessThan(text.indexOf(act))
    }
  })

  it("says what to do about it, in lowercase", () => {
    for (const reason of ["network", "dots"] as const) {
      expect(failureFrom({ online: true, status: 403, reason })).toBe(reason)
      expect(sendLinkErrorText(reason)).toBe(sendLinkErrorText(reason).toLowerCase())
    }
  })
})
