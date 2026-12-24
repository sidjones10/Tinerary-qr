/** The youngest someone can be to use tinerary (Sid, 24 Dec 2026; it was 13). The terms and privacy page say the same. */
export const MIN_AGE = 18

/** "7/4/2001" or "07/04/2001" as 2001-07-04. Null when it isn't a real, past date. */
export function parseBirthDate(typed: unknown, today = new Date()): string | null {
  const found = typeof typed === "string" ? /^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})\s*$/.exec(typed) : null
  if (!found) return null
  const [month, day, year] = found.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (year < 1900 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date > today) return null
  return date.toISOString().slice(0, 10)
}

/** Whole years between a birth date (yyyy-mm-dd) and today. */
export function ageOn(birthDate: string, today = new Date()): number {
  const [year, month, day] = birthDate.split("-").map(Number)
  const before = today.getUTCMonth() + 1 < month || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day)
  return today.getUTCFullYear() - year - (before ? 1 : 0)
}

/** Slashes added as the digits are typed: 07042001 reads 07/04/2001. */
export function birthDateTyping(raw: string, before = ""): string {
  // Deleting is left alone, or the slash would come straight back.
  if (raw.length < before.length) return raw
  if (/\/$/.test(raw) || /^\d\/|\/\d\//.test(raw)) return raw.replace(/[^\d/]/g, "").slice(0, 10)
  const digits = raw.replace(/\D/g, "").slice(0, 8)
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter((part, i) => part || (i === 1 && digits.length === 2)).join("/")
}
