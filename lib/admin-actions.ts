/**
 * Story 78: every dangerous admin button says what it will do.
 *
 * One place that decides, for each admin action, what the confirm says: the
 * target by name, exactly what changes or is removed, whether it can be
 * undone, and the word to type before a delete goes ahead. The admin pages
 * show these plans and the server routes check the typed word again, so a
 * delete can't happen from a stray click or a hand-made request.
 *
 * Everything here is pure; the counts come from lib/admin-action-counts.ts.
 */

export type AdminActionKind =
  | "make_admin"
  | "remove_admin"
  | "reset_user"
  | "delete_user"
  | "delete_trip"
  | "hide_from_discover"
  | "unhide_from_discover"
  | "view_as"

export interface ConfirmPlan {
  kind: AdminActionKind
  /** Dialog heading, lowercase. */
  title: string
  /** Who or what it happens to, as stored (never changed). */
  target: string
  /** Exactly what changes or is removed. */
  changes: string[]
  /** What stays as it is, so nobody has to guess. */
  keeps: string[]
  /** Plain sentence: can this be undone, and how. */
  undo: string
  undoable: boolean
  /** The word to type before the button works, or null when none is needed. */
  typeToConfirm: string | null
  /** A reason must be written (hide from discover). */
  needsReason: boolean
  /** The confirm button's label. */
  button: string
}

export interface AdminUserTarget {
  id: string
  name?: string | null
  username?: string | null
  is_admin?: boolean | null
  role?: string | null
}

export interface AdminTripTarget {
  id: string
  title?: string | null
  kind?: string | null
  is_public?: boolean | null
  show_on_discover?: boolean | null
  hidden_from_discover?: boolean | null
}

/** Counts of what a user delete or reset removes. null = couldn't be counted. */
export interface UserDataCounts {
  plans: number | null
  comments: number | null
  saves: number | null
  activity: number | null
  alerts: number | null
}

/** Counts of what a trip delete removes. null = couldn't be counted. */
export interface TripDataCounts {
  stops: number | null
  answers: number | null
  comments: number | null
  photos: number | null
  expenses: number | null
  packing: number | null
  saves: number | null
  copies: number | null
}

export const isAdminUser = (u: Pick<AdminUserTarget, "is_admin" | "role">) => u.is_admin === true || u.role === "admin"

/** How a user is named in a confirm: their username, else their name, else "someone". */
export function userLabel(u: AdminUserTarget): string {
  const username = u.username?.trim()
  if (username) return `@${username}`
  const name = u.name?.trim()
  return name || "someone"
}

/**
 * The word typed to confirm a user delete or reset: the username, else the
 * name. Someone with neither is confirmed by typing "delete".
 */
export function userConfirmWord(u: AdminUserTarget): string {
  return u.username?.trim() || u.name?.trim() || "delete"
}

/** The word typed to confirm a trip delete: its title, else "delete". */
export function tripConfirmWord(t: AdminTripTarget): string {
  return t.title?.trim() || "delete"
}

/**
 * Does what was typed match? Spaces at the ends and letter case don't
 * matter, a leading "@" on a username doesn't either; everything else must.
 */
export function typedMatches(typed: unknown, expected: string): boolean {
  if (typeof typed !== "string") return false
  const norm = (s: string) => s.trim().replace(/^@/, "").replace(/\s+/g, " ").toLowerCase()
  const want = norm(expected)
  return want.length > 0 && norm(typed) === want
}

const n = (count: number | null, one: string, many: string) =>
  count === null ? many : `${count} ${count === 1 ? one : many}`

const nounFor = (t: AdminTripTarget) => (t.kind === "event" ? "event" : "trip")

/** Which actions the user menu offers for this person. */
export function userMenuFor(u: AdminUserTarget, meId: string | null) {
  const admin = isAdminUser(u)
  const self = !!meId && u.id === meId
  return {
    makeAdmin: !admin,
    // You can't take admin away from yourself here: someone else has to.
    removeAdmin: admin && !self,
    reset: !self,
    delete: !self,
  }
}

export function planMakeAdmin(u: AdminUserTarget): ConfirmPlan {
  const who = userLabel(u)
  return {
    kind: "make_admin",
    title: `make ${who} an admin?`,
    target: who,
    changes: [
      `${who} can open every admin page`,
      "they can see every user and every trip and event, private ones included",
      "they can reset, delete and hide other people's accounts and plans, and make other people admins",
    ],
    keeps: ["their own trips, events and profile stay as they are"],
    undo: "you can undo this: \"remove admin\" takes it away again.",
    undoable: true,
    typeToConfirm: null,
    needsReason: false,
    button: "make admin",
  }
}

export function planRemoveAdmin(u: AdminUserTarget): ConfirmPlan {
  const who = userLabel(u)
  return {
    kind: "remove_admin",
    title: `remove admin from ${who}?`,
    target: who,
    changes: [`${who} can no longer open the admin pages or use admin actions`],
    keeps: ["their account, trips, events and profile stay as they are"],
    undo: "you can undo this: \"make admin\" gives it back.",
    undoable: true,
    typeToConfirm: null,
    needsReason: false,
    button: "remove admin",
  }
}

export function planResetUser(u: AdminUserTarget, c: UserDataCounts): ConfirmPlan {
  const who = userLabel(u)
  return {
    kind: "reset_user",
    title: `reset ${who}'s account?`,
    target: who,
    changes: [
      `deletes ${n(c.plans, "trip or event they made", "trips and events they made")}, with everything on them (stops, answers, photos, expenses, comments)`,
      `deletes ${n(c.comments, "comment they wrote", "comments they wrote")}`,
      `deletes ${n(c.saves, "save or like", "saves and likes")}`,
      `deletes ${n(c.activity, "activity record", "activity records")} (views and clicks)`,
      "clears their bio, photo, cover image, location and website",
    ],
    keeps: [
      "their sign-in, email, name and username",
      "copies other people stole from their plans",
    ],
    undo: "this can't be undone. nothing it deletes can be brought back.",
    undoable: false,
    typeToConfirm: userConfirmWord(u),
    needsReason: false,
    button: "reset account",
  }
}

export function planDeleteUser(u: AdminUserTarget, c: UserDataCounts): ConfirmPlan {
  const who = userLabel(u)
  return {
    kind: "delete_user",
    title: `delete ${who} for good?`,
    target: who,
    changes: [
      "deletes their account and sign-in; they can't log in again with it",
      `deletes ${n(c.plans, "trip or event they made", "trips and events they made")}, with everything on them (stops, answers, photos, expenses, comments)`,
      `deletes ${n(c.comments, "comment they wrote", "comments they wrote")}`,
      `deletes ${n(c.saves, "save or like", "saves and likes")}`,
      `deletes ${n(c.activity, "activity record", "activity records")} (views and clicks)`,
      `deletes ${n(c.alerts, "alert", "alerts")} sent to them`,
      "deletes every file they uploaded (photos, covers)",
      "deletes their profile",
    ],
    keeps: ["copies other people stole from their plans (they lose the link back)"],
    undo: "this can't be undone. nothing it deletes can be brought back.",
    undoable: false,
    typeToConfirm: userConfirmWord(u),
    needsReason: false,
    button: "delete for good",
  }
}

export function planDeleteTrip(t: AdminTripTarget, c: TripDataCounts): ConfirmPlan {
  const noun = nounFor(t)
  const title = t.title?.trim() || `this ${noun}`
  return {
    kind: "delete_trip",
    title: `delete "${title}" for good?`,
    target: title,
    changes: [
      `deletes the ${noun} and its link`,
      `deletes ${n(c.stops, "stop", "stops")}`,
      `deletes ${n(c.answers, "answer", "answers")} from people who were asked`,
      `deletes ${n(c.comments, "comment", "comments")}`,
      `deletes ${n(c.photos, "photo", "photos")}`,
      `deletes ${n(c.expenses, "expense", "expenses")} and who paid what`,
      `deletes ${n(c.packing, "packing item", "packing items")}`,
      `removes it from ${n(c.saves, "person's saves and likes", "people's saves and likes")}`,
    ],
    keeps: [
      `the owner's account and their other plans`,
      c.copies ? `${n(c.copies, "copy", "copies")} other people stole stay, without the link back` : "copies other people stole stay, without the link back",
    ],
    undo: "this can't be undone. nothing it deletes can be brought back.",
    undoable: false,
    typeToConfirm: tripConfirmWord(t),
    needsReason: false,
    button: "delete for good",
  }
}

export function planHideFromDiscover(t: AdminTripTarget): ConfirmPlan {
  const noun = nounFor(t)
  const title = t.title?.trim() || `this ${noun}`
  return {
    kind: "hide_from_discover",
    title: `hide "${title}" from discover?`,
    target: title,
    changes: [
      "it no longer shows on discover, explore, or the home feed",
      "if it was featured, it stops being featured",
      `the owner sees a notice on their ${noun} with the reason you write`,
    ],
    keeps: [
      `the ${noun} itself, its link and everything on it`,
      "the owner's own public or private setting",
      "it still shows on the owner's profile and to anyone with the link",
    ],
    undo: "you can undo this: \"unhide\" puts it back on discover.",
    undoable: true,
    typeToConfirm: null,
    needsReason: true,
    button: "hide from discover",
  }
}

export function planUnhideFromDiscover(t: AdminTripTarget): ConfirmPlan {
  const noun = nounFor(t)
  const title = t.title?.trim() || `this ${noun}`
  return {
    kind: "unhide_from_discover",
    title: `put "${title}" back on discover?`,
    target: title,
    changes: [
      "it can show on discover, explore and the home feed again, if the owner has it public",
      "the notice on the owner's page goes away",
    ],
    keeps: ["the owner's public or private setting", "featuring stays off; feature it again if you want"],
    undo: "you can undo this: \"hide from discover\" hides it again.",
    undoable: true,
    typeToConfirm: null,
    needsReason: false,
    button: "unhide",
  }
}

/**
 * "view the site as" (was "account type emulation"): switches only the
 * admin's own account between personal, creator and business so they can
 * check those screens. Nobody else is touched.
 */
export function planViewAs(label: string, businessTier?: string | null): ConfirmPlan {
  const changes = [`your own account shows what a ${label} account sees, until you switch back`]
  if (businessTier) changes.push(`your own business record (if you have one) is set to the ${businessTier} tier`)
  return {
    kind: "view_as",
    title: `view the site as a ${label} account?`,
    target: label,
    changes,
    keeps: ["every other person's account, exactly as it is"],
    undo: "you can undo this: pick personal to switch back.",
    undoable: true,
    typeToConfirm: null,
    needsReason: false,
    button: `switch to ${label}`,
  }
}

/** The longest reason kept for a hide. */
export const HIDE_REASON_MAX = 500

/** A usable hide reason, trimmed, or null when there isn't one. */
export function cleanReason(reason: unknown): string | null {
  if (typeof reason !== "string") return null
  const r = reason.trim()
  if (!r) return null
  return r.slice(0, HIDE_REASON_MAX)
}

/**
 * Can the confirm button be pressed yet? Every typed word must match and a
 * hide needs its reason.
 */
export function confirmReady(plan: ConfirmPlan, typed: string, reason: string): boolean {
  if (plan.typeToConfirm !== null && !typedMatches(typed, plan.typeToConfirm)) return false
  if (plan.needsReason && !cleanReason(reason)) return false
  return true
}
