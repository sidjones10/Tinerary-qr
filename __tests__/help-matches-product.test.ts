import { describe, expect, it, vi } from "vitest"
import fs from "fs"
import path from "path"
import { SUPPORT_SUBJECTS, checkSupportRequest, sendSupportRequest } from "@/lib/support-request"

/**
 * Story 37: help that matches the product.
 *
 * The FAQ described a "people" tab, an "expenses" tab and "invite more
 * friends", none of which exist on the trip page. The contact form offered
 * "payment problem" while nothing is paid, and showed "request submitted"
 * without sending anything anywhere.
 */

const LOCALES = ["en", "de", "es", "fr", "ja", "zh"]
const help = (lang: string) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, "..", "public", "locales", lang, "common.json"), "utf8")).settings.help

const faqText = (lang: string) => {
  const h = help(lang)
  return [1, 2, 3, 4].map((n) => `${h[`faq${n}Question`] ?? ""} ${h[`faq${n}Answer`] ?? ""}`).join(" ")
}

describe("help faq", () => {
  it("never points at the old tabs or the old invite button", () => {
    const en = faqText("en").toLowerCase()
    expect(en).not.toMatch(/"people" tab|people tab/)
    expect(en).not.toMatch(/"expenses" tab|expenses tab/)
    expect(en).not.toContain("invite more friends")
    expect(en).not.toMatch(/email or phone number/)
  })

  it("walks through the current flow: start something, add people, a first name, extras under the plan", () => {
    const en = faqText("en")
    expect(en).toContain("start something")
    expect(en).toContain("add people")
    expect(en).not.toContain("send the link")
    expect(en).toContain("first name")
    expect(en).toContain("i’m in")
    expect(en).toContain("extras")
  })

  it("is rewritten in every language, not just english", () => {
    const old = ["Personen", "Personas", "Personnes", "メンバー", "成员", "Ausgaben\"", "Gastos\"", "Dépenses »", "「費用」タブ", "“费用”标签页"]
    for (const lang of LOCALES) {
      const text = faqText(lang)
      for (const word of old) expect(text, `${lang}: ${word}`).not.toContain(word)
    }
  })

  it("keeps the help area's english copy lowercase", () => {
    const h = help("en")
    const strings = [
      h.title, h.description, h.faq, h.contactSupport, h.subject, h.selectSubject, h.message,
      h.messagePlaceholder, h.submitRequest, h.requestSubmitted, h.requestSubmittedDesc,
      ...Object.values(h.subjects as Record<string, string>),
      ...[1, 2, 3, 4].flatMap((n) => [h[`faq${n}Question`], h[`faq${n}Answer`]]).filter(Boolean),
    ]
    for (const s of strings) expect(s, s).toBe(s.toLowerCase())
  })
})

describe("contact form subjects", () => {
  it("are lowercase and offer no payment problem while nothing is paid", () => {
    expect(SUPPORT_SUBJECTS.map((s) => s.value)).not.toContain("payment-problem")
    for (const lang of LOCALES) expect(help(lang).subjects["payment-problem"], lang).toBeUndefined()
    for (const s of Object.values(help("en").subjects as Record<string, string>)) expect(s).toBe(s.toLowerCase())
  })
})

describe("sending a support request", () => {
  function fakeSupabase(opts: { user?: { id: string; email?: string } | null; insertError?: string } = {}) {
    const insert = vi.fn(async () => ({ error: opts.insertError ? { message: opts.insertError } : null }))
    const from = vi.fn(() => ({ insert }))
    const user = opts.user === undefined ? { id: "u1", email: "a@example.com" } : opts.user
    return {
      client: { auth: { getUser: async () => ({ data: { user } }) }, from } as any,
      from,
      insert,
    }
  }

  it("checks the form before sending", () => {
    expect(checkSupportRequest("", "hello there friend")).toBe("pick a subject.")
    expect(checkSupportRequest("bug-report", "   ")).toBe("write a message.")
    expect(checkSupportRequest("bug-report", "too short")).toBe("say a bit more, at least 10 characters.")
    expect(checkSupportRequest("payment-problem", "hello there friend")).toBe("pick a subject.")
    expect(checkSupportRequest("bug-report", "the map is blank")).toBeNull()
  })

  it("saves the request as a support ticket for the signed-in person", async () => {
    const sb = fakeSupabase()
    const out = await sendSupportRequest(sb.client, "bug-report", "  the map is blank  ")
    expect(out).toEqual({ ok: true, email: "a@example.com" })
    expect(sb.from).toHaveBeenCalledWith("support_tickets")
    expect(sb.insert).toHaveBeenCalledWith({
      user_id: "u1",
      email: "a@example.com",
      subject: "bug report",
      message: "the map is blank",
    })
  })

  it("says so when it could not send, so no confirmation is shown", async () => {
    const failed = await sendSupportRequest(fakeSupabase({ insertError: "boom" }).client, "bug-report", "the map is blank")
    expect(failed).toEqual({ ok: false, error: "that didn’t send. try again in a minute." })

    const signedOut = fakeSupabase({ user: null })
    expect(await sendSupportRequest(signedOut.client, "bug-report", "the map is blank")).toEqual({
      ok: false,
      error: "sign in to send a message.",
    })
    expect(signedOut.insert).not.toHaveBeenCalled()
  })
})
