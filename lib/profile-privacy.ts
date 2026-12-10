/**
 * A profile's privacy setting covers the profile page and its list of trips.
 * It never decides who can open a trip: the trip's own setting does that.
 */
export type ProfilePrivacy = "public" | "followers" | "private"

export function toProfilePrivacy(value: unknown): ProfilePrivacy {
  return value === "followers" || value === "private" ? value : "public"
}

/** What someone else sees at the address of a profile that is not open to them. */
export const PRIVATE_PROFILE_TITLE = "this profile is private"
export const PRIVATE_PROFILE_BODY = "trips and events they shared with a link still open from that link."

/**
 * True when saving should first ask about trips on discover: the profile is
 * moving to followers-only or private, and something of theirs is on discover.
 * Staying on the same setting never asks again.
 */
export function asksAboutDiscover(saved: ProfilePrivacy, next: ProfilePrivacy, onDiscover: number): boolean {
  return next !== "public" && next !== saved && onDiscover > 0
}

/** "trips", "events" or "trips and events", for what is on discover. */
export function discoverNoun(trips: number, events: number): string {
  if (trips > 0 && events > 0) return "trips and events"
  if (events > 0) return "events"
  return "trips"
}

/** "3 of your trips are on discover. take them off?" */
export function discoverQuestion(trips: number, events: number): string {
  const count = trips + events
  return `${count} of your ${discoverNoun(trips, events)} ${count === 1 ? "is" : "are"} on discover. take ${count === 1 ? "it" : "them"} off?`
}

export const DISCOVER_TAKE_OFF = "take them off"
export const DISCOVER_LEAVE = "leave them"
export const DISCOVER_NOTE = "either way, a link you already shared still opens."
export const DISCOVER_TAKE_OFF_FAILED = "your profile setting saved, but those are still on discover. try again."

/** Splits the rows that are on discover into trips and events. */
export function countOnDiscover(rows: { kind?: string | null }[]): { trips: number; events: number } {
  const events = rows.filter((row) => row.kind === "event").length
  return { trips: rows.length - events, events }
}
