/**
 * Story 103: one set of words for who sees what, used everywhere.
 *
 * What is true (stories 63, 89, 90, 91): anyone holding a plan's link sees
 * its street addresses, notes and who's in. On a plan listed on discover,
 * people who find it there see each stop's area, no notes and no names,
 * unless the owner switched "show exact addresses / notes to everyone" on.
 */

/** Under an address in the editor. */
export const ADDRESS_LINE = "anyone with your link sees this. people who find the plan on discover see the area only."

/** Under a note in the editor. */
export const NOTE_LINE = "anyone with your link sees this. people who find the plan on discover don’t."

/** Under the owner's "show … to everyone" switches when they are off. */
export const ADDRESS_SWITCH_OFF = "anyone with your link sees every address. people who find the plan on discover see the area only."
export const NOTE_SWITCH_OFF = "anyone with your link sees every note. people who find the plan on discover don’t."

/** Under an address or a note on a private plan: there is no discover view. */
export const LINK_ONLY_LINE = "anyone with your link sees this."

/** Under an address or a note when the owner shows it to everyone. */
export const EVERYONE_LINE = "anyone who finds this on discover sees it."

/** Under the first-name box in the answer form. */
export const NAME_PROMISE = "anyone with this plan’s link can see your name."

/** In the add-people sheet, under the link. */
export const LINK_SEES_ALL = "anyone with this link sees the addresses, notes and who’s in. send it only to people you’d tell in person."

/** On the stolen copy. */
export const STEAL_LEFT_BEHIND = "addresses and notes weren’t copied."

/** The owner's switch on a private plan. */
export const STEAL_SWITCH_LABEL = "let people with the link steal this"
export const STEAL_SWITCH_ON = "they get a copy of the stops and times. addresses, notes, photos and names stay here."
export const STEAL_SWITCH_OFF = "nobody can copy this plan."

/** When the owner switched stealing off and someone tries anyway. */
export const STEAL_OFF_MESSAGE = "the owner turned off stealing for this one."

/** Which line goes under an address or a note in the editor. */
export function detailLine(kind: "address" | "note", opts: { listed: boolean; shownToEveryone: boolean }): string {
  if (!opts.listed) return LINK_ONLY_LINE
  if (opts.shownToEveryone) return EVERYONE_LINE
  return kind === "address" ? ADDRESS_LINE : NOTE_LINE
}

/** Whether "steal this" is offered: always on discover, else the owner's switch. */
export function canSteal(trip: { listed?: boolean | null; allow_link_steal?: boolean | null }): boolean {
  return trip.listed === true || trip.allow_link_steal !== false
}
