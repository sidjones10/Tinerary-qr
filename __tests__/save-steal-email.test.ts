import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { continueAction, continueNext, saveHref, saveReturnPath } from "@/lib/save-steal"
import { arrivalPath } from "@/lib/send-link"

/** Story 94: save and steal ask for an email, nothing more. */

const ID = "83838383-8383-4838-8838-838383838383"
const read = (path: string) => readFileSync(path, "utf8")

describe("where save and steal send a signed-out visitor", () => {
  it("save goes to the save page, which comes back to the plan it was tapped on", () => {
    const url = new URL(saveHref(ID, "/p/birthday-dinner?from=discover"), "https://tinerary.com")
    expect(url.pathname).toBe(`/save/${ID}`)
    expect(url.searchParams.get("back")).toBe("/p/birthday-dinner?from=discover")
    expect(saveReturnPath(ID, "/p/birthday-dinner")).toBe("/p/birthday-dinner")
  })

  it("never comes back to another site", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "", null]) {
      expect(saveReturnPath(ID, bad)).toBe(`/event/${ID}`)
      expect(saveHref(ID, bad as string)).toBe(`/save/${ID}`)
    }
  })

  it("the email step only returns to a save or steal page for a real plan", () => {
    expect(continueNext(`/steal/${ID}`)).toBe(`/steal/${ID}`)
    expect(continueNext(`/steal/${ID}?again=1`)).toBe(`/steal/${ID}?again=1`)
    expect(continueNext(saveHref(ID, "/discover"))).toBe(saveHref(ID, "/discover"))
    for (const bad of ["/dashboard", "/steal/not-an-id", `/steal/${ID}/x`, `//evil.example/steal/${ID}`, `https://evil.example/steal/${ID}`, null, 7]) {
      expect(continueNext(bad), String(bad)).toBeNull()
    }
    expect(continueAction(`/save/${ID}`)).toBe("save")
    expect(continueAction(`/steal/${ID}`)).toBe("steal")
  })
})

describe("no sign-up page", () => {
  it("save and steal never open the full sign-up page", () => {
    for (const file of [
      "components/trip-page/trip-page-view.tsx",
      "components/discover/discover-card.tsx",
      "app/steal/[id]/page.tsx",
      "app/save/[id]/page.tsx",
    ]) {
      expect(read(file), file).not.toMatch(/tab=signup|stealSignupHref/)
    }
  })

  it("the email step asks for an email address and a date of birth, nothing else", () => {
    const step = read("components/email-step.tsx")
    expect(step.match(/<input/g)).toHaveLength(2)
    expect(step).toMatch(/type="email"/)
    expect(step).toMatch(/your email, and your date of birth\. tinerary is \$\{MIN_AGE\} and over\./)
    expect(step).not.toMatch(/type="password"|Checkbox|<select/i)
  })

  it("the server refuses under 18 and a missing date before any account, email or record", () => {
    const route = read("app/api/auth/continue/route.ts")
    const refused = route.indexOf('reason: "age"')
    expect(refused).toBeGreaterThan(0)
    for (const later of ["createUser(", "emailBlock(request", ".insert(", "sendSignInLinkEmail("]) expect(route.indexOf(later), later).toBeGreaterThan(refused)
  })

  it("the email step's server never signs anyone in on the say-so of a typed address, new or not (story 94)", () => {
    const route = read("app/api/auth/continue/route.ts")
    expect(route).not.toMatch(/verifyOtp\(/)
    expect(route.match(/status: "signed-in"/g)).toHaveLength(1)
    expect(route).toMatch(/if \(current\) return answer\(\{ status: "signed-in" \}\)/)
  })
})

describe("just save it", () => {
  it("the last create step offers both add people and just save it", () => {
    const editor = read("components/start/plan-editor.tsx")
    expect(editor).toMatch(/just save it/)
    expect(editor).toMatch(/add people/)
  })

  it("an emailed link for 'just save it' comes back to open the plan, not the share sheet", () => {
    expect(arrivalPath("trip", null, "open")).toBe("/start/plan?type=trip&send=1&then=open")
    expect(arrivalPath("event", "abc", "open")).toBe("/start/plan?type=event&send=1&claim=abc&then=open")
    expect(arrivalPath("event")).toBe("/start/plan?type=event&send=1")
  })
})
