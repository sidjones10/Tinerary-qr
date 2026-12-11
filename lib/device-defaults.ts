// Time zone and date format come from the device unless the person picked one
// in settings. Pure helpers, safe on the client and the server.

import { getLocalTimeZone, isValidTimeZone } from "@/lib/timezone"

/** The settings value that means "follow this device". Never stored. */
export const AUTO = "auto"

/** The time zones settings offers, and the IANA zone each one stands for. */
export const TIME_ZONE_CHOICES = {
  pacific: "America/Los_Angeles",
  mountain: "America/Denver",
  central: "America/Chicago",
  eastern: "America/New_York",
  gmt: "Etc/GMT",
  cet: "Europe/Paris",
} as const

export type TimeZoneChoice = keyof typeof TIME_ZONE_CHOICES

export const DATE_FORMATS = ["mm/dd/yyyy", "dd/mm/yyyy", "yyyy/mm/dd"] as const
export type DateFormat = (typeof DATE_FORMATS)[number]

/**
 * Preferences saved from this version on hold a time zone or date format only
 * when the person picked one. Before it, the form saved every field on any
 * save, with "pacific" and "mm/dd/yyyy" filled in for everyone.
 */
export const PREFS_VERSION = 2
const OLD_TIME_ZONE_DEFAULT = "pacific"

type StoredPrefs = Record<string, unknown> | null | undefined

const isCurrent = (prefs: StoredPrefs) => Number(prefs?.version) >= PREFS_VERSION

/** The time zone the person picked, or null when they never did. */
export function chosenTimeZone(prefs: StoredPrefs): TimeZoneChoice | null {
  const value = prefs?.timeZone
  if (typeof value !== "string" || !(value in TIME_ZONE_CHOICES)) return null
  // An old row holding the old default was filled in by the form, not picked.
  if (!isCurrent(prefs) && value === OLD_TIME_ZONE_DEFAULT) return null
  return value as TimeZoneChoice
}

/**
 * The date format the person picked, or null when they never did. A date
 * format in an old row is never treated as picked: the old form saved it with
 * every save of the card and nothing in the app read it, so it is not a choice
 * anyone can be held to. The row is left as it is; only how it is read changes.
 */
export function chosenDateFormat(prefs: StoredPrefs): DateFormat | null {
  const value = prefs?.dateFormat
  if (typeof value !== "string" || !(DATE_FORMATS as readonly string[]).includes(value)) return null
  if (!isCurrent(prefs)) return null
  return value as DateFormat
}

/** The order a locale writes a numeric date in: "mm/dd/yyyy" for en-US, "dd/mm/yyyy" for en-GB. */
export function localeDateFormat(locale?: string | string[]): DateFormat {
  try {
    const order = new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(Date.UTC(2001, 1, 3, 12)))
      .map((part) => part.type)
      .filter((type) => type === "year" || type === "month" || type === "day")
      .join("-")
    if (order === "day-month-year") return "dd/mm/yyyy"
    if (order === "year-month-day") return "yyyy/mm/dd"
    return "mm/dd/yyyy"
  } catch {
    return "mm/dd/yyyy"
  }
}

/** The browser's locale, when there is a browser. */
export function deviceLocale(): string | undefined {
  return typeof navigator !== "undefined" && navigator.language ? navigator.language : undefined
}

/** "central time" for America/Chicago; the zone's own name when there is no plain one. */
export function timeZoneName(timeZone: string | null | undefined): string {
  if (!isValidTimeZone(timeZone)) return ""
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")
    if (part?.value) return part.value.toLowerCase()
  } catch {
    // Older runtimes do not know "longGeneric".
  }
  return timeZone.replace(/_/g, " ").toLowerCase()
}

/** What the two settings save: a value only where the person picked one. */
export function storedRegionChoices(timeZone: string, dateFormat: string): { version: number; timeZone?: string; dateFormat?: string } {
  return {
    version: PREFS_VERSION,
    ...(timeZone in TIME_ZONE_CHOICES ? { timeZone } : {}),
    ...((DATE_FORMATS as readonly string[]).includes(dateFormat) ? { dateFormat } : {}),
  }
}

// The picked zone for whoever is signed in on this device. Set once their
// preferences load; kept in the browser so the first paint already has it.
const STORAGE_KEY = "tinerary.time-zone"
let picked: string | null | undefined

function readPicked(): string | null {
  if (picked !== undefined) return picked
  if (typeof window === "undefined") return null
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    picked = isValidTimeZone(saved) ? saved : null
  } catch {
    picked = null
  }
  return picked
}

/** Record the zone the signed-in person picked; null when they follow the device or signed out. */
export function setPickedTimeZone(choice: TimeZoneChoice | null): void {
  picked = choice ? TIME_ZONE_CHOICES[choice] : null
  if (typeof window === "undefined") return
  try {
    if (picked) window.localStorage.setItem(STORAGE_KEY, picked)
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private mode: the choice still holds for this page.
  }
}

/** The zone the person picked, or null when they follow the device. */
export function pickedTimeZone(): string | null {
  return readPicked()
}

/** The zone dates and countdowns are worked out in: the picked one, else the device's. */
export function viewerTimeZone(): string | null {
  return readPicked() || getLocalTimeZone()
}
