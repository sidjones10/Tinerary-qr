import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { failureFrom, sendLinkErrorText, checkEmailText } from "@/lib/send-link"
import { PENDING_DAYS, addWaiting, forgetWaiting, listWaiting, waitingText } from "@/lib/pending-confirm"
import { confirmEmailCopy } from "@/lib/emails/confirm-save"
import { offersPassword } from "@/lib/password-offer"
import { sessionOnly } from "@/lib/shared-device"

/**
 * Story 102: a returning person can save a plan by email.
 */

describe("errors say what is true", () => {
  it("only says check your connection when the device is offline", () => {
    expect(sendLinkErrorText("offline")).toMatch(/check your connection/)
    for (const reason of ["email", "busy", "mail", "server", "other"] as const) {
      expect(sendLinkErrorText(reason), reason).not.toMatch(/connection/)
    }
  })

  it("a server fault is ours, and the plan is still on the device", () => {
    expect(sendLinkErrorText("server")).toBe("that’s on us, not you. your plan is saved on this device. try again in a minute.")
    expect(sendLinkErrorText("other")).toBe(sendLinkErrorText("server"))
  })

  it("tells offline from a server fault", () => {
    expect(failureFrom({ online: false })).toBe("offline")
    expect(failureFrom({ online: true, thrown: true })).toBe("server")
    expect(failureFrom({ online: true, status: 500 })).toBe("server")
    expect(failureFrom({ online: true, status: 502, reason: "mail" })).toBe("mail")
    expect(failureFrom({ online: true, status: 429, reason: "busy" })).toBe("busy")
    expect(failureFrom({ online: true, status: 400, reason: "email" })).toBe("email")
  })

  it("check your email names the plan, the same words for every address", () => {
    expect(checkEmailText("Lake Day")).toBe("tap the link to save Lake Day.")
    expect(checkEmailText("")).toBe("tap the link to save your plan.")
  })
})

describe("a plan waiting on this device", () => {
  const store: Record<string, string> = {}
  beforeEach(() => {
    ;(globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => (store[k] = v),
        removeItem: (k: string) => delete store[k],
      },
    }
  })
  afterEach(() => {
    for (const k of Object.keys(store)) delete store[k]
    delete (globalThis as any).window
  })

  it("is kept for 7 days, then forgotten", () => {
    const now = Date.parse("2026-12-14T00:00:00Z")
    addWaiting({ key: "/save/a", kind: "save", title: "Lake Day", email: "sam@example.com", path: "/save/a" }, now)
    expect(listWaiting(now + 6 * 86_400_000)).toHaveLength(1)
    expect(PENDING_DAYS).toBe(7)
    expect(listWaiting(now + 7 * 86_400_000 + 1)).toHaveLength(0)
  })

  it("one entry per plan, and it goes once confirmed", () => {
    const now = Date.now()
    addWaiting({ key: "draft", kind: "plan", title: "A", email: "a@example.com", path: "/start/plan?type=event&send=1" }, now)
    addWaiting({ key: "draft", kind: "plan", title: "B", email: "a@example.com", path: "/start/plan?type=event&send=1" }, now)
    expect(listWaiting(now).map((w) => w.title)).toEqual(["B"])
    forgetWaiting("draft")
    expect(listWaiting(now)).toHaveLength(0)
  })

  it("home says how many are waiting", () => {
    expect(waitingText(1)).toBe("1 plan waiting for you to confirm")
    expect(waitingText(2)).toBe("2 plans waiting for you to confirm")
  })
})

describe("the email for an address that already has an account", () => {
  it("asks them to confirm it’s them, with one button", () => {
    const copy = confirmEmailCopy("Lake Day", "save")
    expect(copy.heading).toBe("confirm it’s you to save Lake Day")
    expect(copy.button).toBe("confirm it’s me")
    expect(confirmEmailCopy("Lake Day", "steal").heading).toBe("confirm it’s you to steal Lake Day")
  })
})

describe("returning people", () => {
  it("offers a password once, after the second emailed-link sign-in, to accounts without one", () => {
    const base = { user_metadata: { signup: "send-link" }, app_metadata: {} as Record<string, unknown> }
    expect(offersPassword({ ...base, app_metadata: { link_sign_ins: 1 } })).toBe(false)
    expect(offersPassword({ ...base, app_metadata: { link_sign_ins: 2 } })).toBe(true)
    expect(offersPassword({ ...base, app_metadata: { link_sign_ins: 3, password_offered: true } })).toBe(false)
    expect(offersPassword({ ...base, app_metadata: { link_sign_ins: 2, password_set: true } })).toBe(false)
    // An account made with a password is never asked.
    expect(offersPassword({ user_metadata: {}, app_metadata: { link_sign_ins: 5 } })).toBe(false)
  })

  it("on a shared device the sign-in ends when the browser closes", () => {
    expect(sessionOnly({ path: "/", maxAge: 34560000, sameSite: "lax" })).toEqual({ path: "/", sameSite: "lax" })
  })
})

describe("every 5xx from start, save and steal is logged", () => {
  for (const file of ["app/api/start/send-link/route.ts", "app/api/start/pending/route.ts", "app/api/auth/continue/route.ts"]) {
    it(file, () => {
      const route = readFileSync(file, "utf8")
      // No bare 500s: every server fault goes through serverFault(), which writes error_logs.
      expect(route).not.toMatch(/\b50[0-9]\s*\)/)
      expect(route).toMatch(/serverFault\(/)
    })
  }
})
