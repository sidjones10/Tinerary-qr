import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  EMPTY_PROFILE_FORM,
  PROFILE_PLACEHOLDERS,
  changedFields,
  profileToForm,
  profileUpdate,
  saveButton,
  settingsCard,
} from "@/lib/profile-form"

const row = {
  name: "Noor Haddad",
  username: "noor",
  bio: "Slow trains, long lunches.",
  location: "San Antonio",
  website: "https://noor.example",
  phone: "",
  avatar_url: "https://img.example/noor.jpg",
}
const saved = profileToForm(row, { email: "noor@example.com" })
const src = readFileSync(join(process.cwd(), "components/profile-settings.tsx"), "utf8")

describe("edit profile loads what is saved", () => {
  it("puts every saved value in the form", () => {
    expect(saved).toEqual({
      fullName: "Noor Haddad",
      username: "noor",
      email: "noor@example.com",
      phone: "",
      bio: "Slow trains, long lunches.",
      location: "San Antonio",
      website: "https://noor.example",
    })
  })

  it("copes with a profile that has nothing saved yet", () => {
    expect(profileToForm(null, null)).toEqual(EMPTY_PROFILE_FORM)
    expect(profileToForm({ bio: null, location: undefined }, { email: null }).bio).toBe("")
  })

  it("falls back to the table the public profile reads", () => {
    expect(src).toContain('.from("my_profile")')
    expect(src).toMatch(/\.from\("profiles"\)\s*\.select\("name, username, bio, location, website, avatar_url, avatar_path"\)/)
  })
})

describe("saving never wipes a saved value", () => {
  it("writes nothing before the saved values have loaded", () => {
    expect(profileUpdate(null, EMPTY_PROFILE_FORM)).toEqual({})
    expect(profileUpdate(null, { ...EMPTY_PROFILE_FORM, fullName: "Noor" })).toEqual({})
  })

  it("writes nothing when nothing changed", () => {
    expect(profileUpdate(saved, { ...saved })).toEqual({})
  })

  it("sends only the field that changed, never an untouched one", () => {
    const update = profileUpdate(saved, { ...saved, fullName: "Noor H" })
    expect(update).toEqual({ name: "Noor H" })
    expect(update).not.toHaveProperty("bio")
    expect(update).not.toHaveProperty("location")
  })

  it("does not blank bio and location when the form is empty but the saved values are too", () => {
    // What used to happen: the form failed to load, stayed empty, and a save sent "" for everything.
    const neverLoaded = profileToForm(null, { email: "noor@example.com" })
    expect(profileUpdate(neverLoaded, { ...neverLoaded, fullName: "Noor" })).toEqual({ name: "Noor" })
  })

  it("clears a value only when the person cleared it", () => {
    expect(profileUpdate(saved, { ...saved, bio: "" })).toEqual({ bio: "" })
    expect(profileUpdate(saved, { ...saved, bio: "   " })).toEqual({ bio: "" })
  })

  it("treats added spaces as no change", () => {
    expect(changedFields(saved, { ...saved, location: " San Antonio " })).toEqual([])
  })

  it("saves the email through the account, not the profile row", () => {
    expect(profileUpdate(saved, { ...saved, email: "new@example.com" })).toEqual({})
    expect(changedFields(saved, { ...saved, email: "new@example.com" })).toEqual(["email"])
  })

  it("is the only thing the form sends to the profiles table", () => {
    expect(src).toContain("const update = profileUpdate(saved, formData)")
    expect(src).toContain(".update({ ...update, updated_at:")
    expect(src).not.toMatch(/bio: formData\.bio|location: formData\.location/)
  })
})

describe("the save button", () => {
  it('reads "save changes" and is off until something changed', () => {
    expect(saveButton("idle", true, false)).toEqual({ label: "save changes", disabled: true })
    expect(saveButton("idle", true, true)).toEqual({ label: "save changes", disabled: false })
  })

  it('never says "saving…" while the page is only loading', () => {
    expect(saveButton("idle", false, false)).toEqual({ label: "save changes", disabled: true })
    expect(src).not.toContain("setIsLoading")
  })

  it('says "saving…" only while saving, then "saved"', () => {
    expect(saveButton("saving", true, true)).toEqual({ label: "saving…", disabled: true })
    expect(saveButton("saved", true, false)).toEqual({ label: "saved", disabled: true })
  })

  it('goes back to "save changes" on the next edit', () => {
    expect(saveButton("saved", true, true)).toEqual({ label: "save changes", disabled: false })
  })
})

describe("the words and the photo", () => {
  it("uses the new placeholders and drops the old ones", () => {
    expect(PROFILE_PLACEHOLDERS).toEqual({ bio: "a line about how you travel", location: "your city" })
    expect(src).toContain("placeholder={PROFILE_PLACEHOLDERS.bio}")
    expect(src).toContain("placeholder={PROFILE_PLACEHOLDERS.location}")
    expect(src).not.toMatch(/Travel enthusiast and foodie|Los Angeles, CA/i)
  })

  it('shows "remove" only when there is a photo', () => {
    expect(src).toContain("{avatarUrl && !avatarBroken && (")
  })
})

describe("the card beside the form (story 70 holds here too)", () => {
  const nav = readFileSync(join(process.cwd(), "components/settings-nav.tsx"), "utf8")

  it("never shows a handle or a name made from the email", () => {
    // Live 11 Dec: an account with no saved username showed "@dorseysa01", the email's handle.
    expect(settingsCard({ email: "dorseysa01@gmail.com", user_metadata: { name: "Saf", username: "dorseysa01" } })).toEqual({
      name: "Saf",
      handle: null,
    })
    expect(settingsCard({ email: "qa-test-dani@example.com", user_metadata: { username: "qa-test-dani_cffaf7ad" } })).toEqual({
      name: "someone",
      handle: null,
    })
    expect(settingsCard({ email: "sam@example.com", user_metadata: {} }).name).toBe("someone")
  })

  it("shows the name and handle the person chose", () => {
    expect(settingsCard({ email: "nhaddad@example.com", user_metadata: { name: "Noor", username: "noor_h" } })).toEqual({
      name: "Noor",
      handle: "@noor_h",
    })
  })

  it("is what the settings card renders, with no email and no made-up \"@user\"", () => {
    expect(nav).toContain("settingsCard(user)")
    expect(nav).not.toContain("user?.email}")
    expect(nav).not.toContain('|| "user"')
  })
})
