import { NO_NAME, isFromEmail } from "@/lib/display-name"

/**
 * Edit profile: what the form shows, what counts as a change, and what a
 * save is allowed to write. Pure, so the "never wipe a saved value" rule can
 * be tested on its own.
 */

export interface ProfileForm {
  fullName: string
  username: string
  email: string
  phone: string
  bio: string
  location: string
  website: string
}

export const EMPTY_PROFILE_FORM: ProfileForm = {
  fullName: "",
  username: "",
  email: "",
  phone: "",
  bio: "",
  location: "",
  website: "",
}

export const PROFILE_PLACEHOLDERS = {
  bio: "a line about how you travel",
  location: "your city",
} as const

type Row = Record<string, unknown> | null | undefined
const text = (value: unknown) => (typeof value === "string" ? value : "")

/** Every saved value, as the form shows it. */
export function profileToForm(row: Row, account?: { email?: string | null; phone?: string | null } | null): ProfileForm {
  return {
    fullName: text(row?.name),
    username: text(row?.username),
    email: text(account?.email),
    phone: text(row?.phone) || text(account?.phone),
    bio: text(row?.bio),
    location: text(row?.location),
    website: text(row?.website),
  }
}

/** Form field → column in the profiles table. Email is saved through the account, not here. */
const COLUMNS: Record<Exclude<keyof ProfileForm, "email">, string> = {
  fullName: "name",
  username: "username",
  phone: "phone",
  bio: "bio",
  location: "location",
  website: "website",
}

/** The fields the person actually changed since the form was loaded. */
export function changedFields(saved: ProfileForm, form: ProfileForm): (keyof ProfileForm)[] {
  return (Object.keys(saved) as (keyof ProfileForm)[]).filter((key) => form[key].trim() !== saved[key].trim())
}

/**
 * The columns a save writes: only the ones the person changed. A field they
 * did not touch is never sent, so a form that failed to load, or loaded
 * late, cannot replace a saved value with an empty one. `saved` is null
 * until the saved values have loaded; nothing is written before that.
 */
export function profileUpdate(saved: ProfileForm | null, form: ProfileForm): Record<string, string> {
  if (!saved) return {}
  const update: Record<string, string> = {}
  for (const key of changedFields(saved, form)) {
    if (key === "email") continue
    update[COLUMNS[key]] = form[key].trim()
  }
  return update
}

export type SaveState = "idle" | "saving" | "saved"

/** "save changes", "saving…" only while saving, then "saved" until the next edit. */
export function saveButton(state: SaveState, loaded: boolean, dirty: boolean): { label: string; disabled: boolean } {
  if (state === "saving") return { label: "saving…", disabled: true }
  if (state === "saved" && !dirty) return { label: "saved", disabled: true }
  return { label: "save changes", disabled: !loaded || !dirty }
}

/**
 * The name and handle on the card beside the form. Never the email, and never
 * a handle the old sign-up code made out of it (story 70): no name reads
 * "someone", and no handle shows no "@" line at all.
 */
export function settingsCard(
  user?: { email?: string | null; user_metadata?: Record<string, unknown> | null } | null,
): { name: string; handle: string | null } {
  const email = user?.email ?? null
  const name = text(user?.user_metadata?.name).trim()
  const username = text(user?.user_metadata?.username).trim()
  return {
    name: name && !isFromEmail(name, email) ? name : NO_NAME,
    handle: username && !isFromEmail(username, email) ? `@${username}` : null,
  }
}
