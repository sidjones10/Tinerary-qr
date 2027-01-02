/**
 * A stand-in for Supabase, for browser tests. It keeps rows in memory and
 * answers the handful of auth and PostgREST calls the app makes, after a
 * delay the test sets, so a slow connection can be played back exactly.
 *
 *   POST /__control {delayMs?, reset?, seed?: {table: rows[]}, rpc?: {name: answer}}
 *   GET  /__control                → { tables, log }
 */
import http from "node:http"
import { randomUUID } from "node:crypto"

export const MOCK_PORT = Number(process.env.MOCK_SUPABASE_PORT || 54399)
export const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`
export const TEST_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "tester@example.com",
  app_metadata: { provider: "email" },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
}

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url")

/** A session the browser client accepts without asking the server. */
export function testSession(user = TEST_USER) {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, exp, role: "authenticated", email: user.email, aud: "authenticated" })}.sig`
  return { access_token, refresh_token: `refresh-${user.id}`, token_type: "bearer", expires_in: 3600 * 24, expires_at: exp, user }
}

/** Whose token this is: the `sub` of the bearer token, if it has one. */
function tokenSub(req) {
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer /i, "")
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub || null
  } catch {
    return null
  }
}

/** The cookie @supabase/ssr reads the session from. */
export function sessionCookie() {
  return { name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(testSession())).toString("base64url")}` }
}

/** Columns with a database default, for rows the tests made without them (migration 120). */
const COLUMN_DEFAULTS = { hidden_from_discover: false }

function matches(row, filters) {
  return filters.every(([column, expr]) => {
    const dot = expr.indexOf(".")
    const op = expr.slice(0, dot)
    const raw = expr.slice(dot + 1)
    const value = row[column] ?? COLUMN_DEFAULTS[column]
    if (op === "eq") return String(value) === raw
    if (op === "neq") return String(value) !== raw
    if (op === "not" && raw === "is.null") return value != null
    if (op === "is") return raw === "null" ? value == null : String(value) === raw
    if (op === "in") return raw.replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, "")).includes(String(value))
    return true
  })
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"])

export function startMock() {
  let tables = {}
  let delayMs = 0
  let log = []
  let rpcs = {}
  let uploads = []
  let misses = {}
  // Accounts, one-time sign-in tokens, emails "sent", sessions ended, and
  // which "continue with" providers are switched on.
  let users = [structuredClone(TEST_USER)]
  let otps = {}
  let emails = []
  let signOuts = []
  let providers = {}
  // Story 102: tables a test pretends are not in the database (as when a
  // migration was never applied), and paths that answer with a server fault.
  let missing = []
  let faults = {}
  const userFor = (req) => users.find((u) => u.id === tokenSub(req)) || users[0]
  const table = (name) => (tables[name] ||= [])

  // The link functions of supabase/migrations/131_links_never_die.sql (story
  // 89), worked out from the seeded trips unless a test gives a fixed answer.
  // A test can seed trip_addresses; otherwise each trip's slug counts as an
  // address it had before story 89 (legacy), and its share link is its
  // link_token, its slug when that is a story 72 random link (as migration
  // 131 does), or else its id without the dashes (32 hex characters).
  const shareTokenOf = (trip) =>
    table("trip_addresses").find((a) => a.itinerary_id === trip.id && a.kind === "share")?.address ??
    trip.link_token ??
    (/^[0-9a-f]{32}$/.test(String(trip.slug)) ? trip.slug : String(trip.id).replace(/-/g, ""))
  const addressOf = (slug) => {
    const value = String(slug || "").toLowerCase().trim()
    const seeded = table("trip_addresses").find((a) => a.address === value)
    if (seeded) return { id: seeded.itinerary_id, kind: seeded.kind }
    const bySlug = table("itineraries").find((row) => row.slug === value)
    if (bySlug) return { id: bySlug.id, kind: shareTokenOf(bySlug) === value ? "share" : "legacy" }
    const byToken = table("itineraries").find((row) => shareTokenOf(row) === value)
    return byToken ? { id: byToken.id, kind: "share" } : null
  }
  const resolveLink = (slug) => {
    const found = addressOf(slug)
    return found && table("itineraries").some((t) => t.id === found.id) ? found.id : null
  }
  // Migration 132: the owner, a co-host, or someone whose invitation or
  // answer counts (any answer, so they can change it).
  const onTrip = (id, user) => {
    if (!user) return false
    const trip = table("itineraries").find((t) => t.id === id)
    if (!trip) return false
    return planRole({ p_itinerary_id: id }, user) === "owner" || planRole({ p_itinerary_id: id }, user) === "group" || Boolean(myInvitation(trip, user))
  }
  // Migration 132's rule, for the functions below.
  const counts = (joinedVia, listed) => joinedVia === "owner" || joinedVia === "share_link" || (joinedVia == null && !listed)
  const shareOk = (trip, token) => Boolean(token) && shareTokenOf(trip) === String(token).toLowerCase()
  const myInvitation = (trip, user) =>
    table("itinerary_invitations").find(
      (v) => v.itinerary_id === trip.id && v.invitee_id === user && !v.removed_at && counts(v.joined_via, trip.show_on_discover === true),
    )
  const isCohost = (id, user) => table("itinerary_attendees").some((a) => a.itinerary_id === id && a.user_id === user && a.role === "admin")
  const planName = (id, user) =>
    String(table("profiles").find((x) => x.id === user)?.name || "").split(" ")[0] || table("guest_rsvps_adopted").find((a) => a.itinerary_id === id && a.user_id === user)?.first_name || "someone"
  const planRole = (args, user) => {
    const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
    if (!trip) return null
    if (user && trip.user_id === user) return "owner"
    // Migration 145 (story 118): a co-host is on the plan, not an owner.
    if (user && isCohost(trip.id, user)) return "group"
    const listed = trip.show_on_discover === true
    const removed = Boolean(args?.p_guest_token) && table("guest_rsvps_removed").some((r) => r.itinerary_id === trip.id && r.guest_token === args.p_guest_token)
    if (removed) return "visitor"
    const inv = user && myInvitation(trip, user)
    if (inv) return inv.status === "declined" || inv.held ? "visitor" : "group"
    if (
      user &&
      !listed &&
      table("itinerary_attendees").some((a) => a.itinerary_id === trip.id && a.user_id === user) &&
      !table("itinerary_invitations").some((v) => v.itinerary_id === trip.id && v.invitee_id === user)
    )
      return "group"
    const guest =
      args?.p_guest_token && table("guest_rsvps").find((r) => r.itinerary_id === trip.id && r.guest_token === args.p_guest_token && counts(r.joined_via, listed))
    if (guest) return guest.response === "no" || guest.held ? "visitor" : "group"
    if (shareOk(trip, args?.p_share_token)) return trip.ask_before_details ? "visitor" : "group"
    return trip.is_public === false ? null : "visitor"
  }
  // Story 115: one saved answer, kept with its record, as migration 141 does.
  const saveChoice = (userId, args) => {
    const person = table("profiles").find((p) => p.id === userId)
    if (!person) return false
    Object.assign(person, { marketing_choice: args.p_choice, marketing_choice_version: args.p_version, marketing_consent: args.p_choice === "yes" })
    table("consent_records").push({ user_id: userId, consent_type: "marketing", consent_version: args.p_version, consent_given: args.p_choice === "yes" })
    return true
  }
  const builtIn = {
    my_marketing_choice: (_args, user) => table("profiles").find((p) => p.id === user)?.marketing_choice ?? "not asked",
    set_my_marketing_choice: (args, user) => saveChoice(user, args),
    set_marketing_choice: (args) => saveChoice(args.p_user_id, args),
    resolve_trip_slug: (args) => resolveLink(args?.p_slug),
    resolve_trip_address: (args) => {
      const found = addressOf(args?.p_address)
      if (!found) return { found: false }
      const trip = table("itineraries").find((t) => t.id === found.id)
      return {
        found: true,
        id: found.id,
        kind: found.kind,
        deleted: !trip,
        slug: trip?.slug ?? null,
        public: !!trip && trip.is_public === true && trip.show_on_discover === true,
        owner_id: trip?.user_id ?? null,
      }
    },
    is_on_trip: (args, user) => onTrip(args?.p_itinerary_id, user),
    trip_share_token: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      return trip && onTrip(trip.id, user) ? shareTokenOf(trip) : null
    },
    trip_share_tokens: (args) =>
      table("itineraries")
        .filter((t) => (args?.p_itinerary_ids || []).includes(t.id))
        .map((t) => ({ itinerary_id: t.id, token: shareTokenOf(t) })),
    trip_link_gate: (args) => {
      const key = String(args?.p_key)
      if ((misses[key] || 0) >= 20) return false
      if (!resolveLink(args?.p_slug)) misses[key] = (misses[key] || 0) + 1
      return true
    },
    // Story 91 (migration 132): who is on the plan. The owner; someone
    // holding the plan's share link (p_share_token); an account the owner
    // added or that answered with the share link; a guest who answered with
    // it. Rows seeded without joined_via were given before story 91: they
    // count only on a plan not listed on discover.
    plan_access: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip) return null
      const role = planRole(args, user)
      const listed = trip.show_on_discover === true
      const answered =
        Boolean(user && myInvitation(trip, user)) ||
        Boolean(args?.p_guest_token && table("guest_rsvps").some((r) => r.itinerary_id === trip.id && r.guest_token === args.p_guest_token && counts(r.joined_via, listed)))
      const held =
        Boolean(user && myInvitation(trip, user)?.held) ||
        Boolean(args?.p_guest_token && table("guest_rsvps").some((r) => r.itinerary_id === trip.id && r.guest_token === args.p_guest_token && r.held))
      const removed = Boolean(args?.p_guest_token) && table("guest_rsvps_removed").some((r) => r.itinerary_id === trip.id && r.guest_token === args.p_guest_token)
      return { role, on_plan: role === "owner" || role === "group", can_answer: role !== "owner" && !removed && (shareOk(trip, args?.p_share_token) || answered), held, cohost: Boolean(user) && trip.user_id !== user && isCohost(trip.id, user) }
    },
    guest_rsvp_respond: (args) => {
      // Migration 112: no answers while the owner has them turned off.
      const plan = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (plan?.invitations_enabled === false) return { __error: { code: "42501", message: "This plan is not taking answers." } }
      const rows = table("guest_rsvps")
      const name = String(args?.p_first_name ?? "").replace(/\s+/g, " ").trim()
      const mine = rows.find((r) => r.itinerary_id === args?.p_itinerary_id && r.guest_token === args?.p_guest_token)
      const share = plan && shareOk(plan, args?.p_share_token)
      // Migration 132: only with the share link, or an answer that already counts.
      if (!share && !(mine && counts(mine.joined_via, plan?.show_on_discover === true))) {
        return { __error: { code: "42501", message: "Open the link you were sent to answer." } }
      }
      if (mine) Object.assign(mine, { first_name: name, response: args.p_response }, counts(mine.joined_via, plan?.show_on_discover === true) ? {} : { joined_via: "share_link" })
      else
        rows.push({
          id: randomUUID(),
          itinerary_id: args.p_itinerary_id,
          guest_token: args.p_guest_token,
          first_name: name,
          response: args.p_response,
          joined_via: "share_link",
          held: plan?.ask_before_details === true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
      return [{ first_name: name, response: args.p_response }]
    },
    // The organiser's list of migration 109 and every answer of migration 132.
    trip_guest_answers: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip || !user || trip.user_id !== user) return []
      const rows = table("guest_rsvps").filter((r) => r.itinerary_id === trip.id)
      const key = (r) => String(r.first_name).replace(/\s+/g, " ").trim().toLowerCase()
      return rows.map((r) => ({
        id: r.id,
        first_name: r.first_name,
        response: r.response,
        possible_duplicate: rows.filter((o) => key(o) === key(r)).length > 1,
      }))
    },
    trip_answers: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip || !user || trip.user_id !== user) return []
      const listed = trip.show_on_discover === true
      const guests = table("guest_rsvps").filter((r) => r.itinerary_id === trip.id)
      const key = (r) => String(r.first_name).replace(/\s+/g, " ").trim().toLowerCase()
      const answer = { accepted: "going", tentative: "maybe", declined: "no" }
      const accounts = table("itinerary_invitations")
          .filter((v) => v.itinerary_id === trip.id && answer[v.status] && !v.removed_at && counts(v.joined_via, listed))
          .map((v) => {
            // Migration 151: the name they typed as a guest here, when the account has none; marked with a guest of the same first name.
            const first_name = planName(trip.id, v.invitee_id)
            return { kind: "account", id: v.id, first_name, response: answer[v.status], held: !!v.held, possible_duplicate: guests.some((g) => key(g).split(" ")[0] === first_name.toLowerCase()), counts: true }
          })
      return [
        ...accounts,
        ...guests.map((r) => ({
          kind: "guest",
          id: r.id,
          first_name: r.first_name,
          response: r.response,
          held: !!r.held,
          possible_duplicate: guests.filter((o) => key(o) === key(r)).length > 1 || accounts.some((a) => a.first_name.toLowerCase() === key(r).split(" ")[0]),
          counts: counts(r.joined_via, listed),
        })),
      ].sort((x, y) => Number(y.held) - Number(x.held))
    },
    // Migration 145 (story 118): picking and removing co-hosts.
    plan_cohosts: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip || trip.user_id !== user) return null
      const person = (id) => {
        const p = table("profiles").find((x) => x.id === id)
        return { user_id: id, first_name: String(p?.name || "someone").split(" ")[0], username: p?.username ?? null }
      }
      const attendees = table("itinerary_attendees").filter((a) => a.itinerary_id === trip.id && a.user_id !== user)
      const cohosts = attendees.filter((a) => a.role === "admin").map((a) => a.user_id)
      const invited = table("itinerary_invitations").filter((v) => v.itinerary_id === trip.id && !v.removed_at && !v.held && v.status !== "declined" && counts(v.joined_via, trip.show_on_discover === true))
      const people = [...new Set([...attendees.map((a) => a.user_id), ...invited.map((v) => v.invitee_id)])].filter((id) => !cohosts.includes(id))
      return {
        // Migration 153: a co-host with no answer, or whose answer was removed.
        cohosts: cohosts.map((id) => ({
          ...person(id),
          no_answer: !table("itinerary_invitations").some((v) => v.itinerary_id === trip.id && v.invitee_id === id && !v.removed_at && ["accepted", "tentative", "declined"].includes(v.status) && counts(v.joined_via, trip.show_on_discover === true)),
        })),
        waiting: table("cohost_invites").filter((c) => c.itinerary_id === trip.id && !c.claimed_at && !c.cancelled_at).map((c) => ({ id: c.id, email: c.email })),
        people: people.map(person),
      }
    },
    cohost_add: (args, user) => {
      if (!builtIn.plan_cohosts(args, user)?.people.some((p) => p.user_id === args.p_user_id)) return false
      const row = table("itinerary_attendees").find((a) => a.itinerary_id === args.p_itinerary_id && a.user_id === args.p_user_id)
      if (row) row.role = "admin"
      else table("itinerary_attendees").push({ id: randomUUID(), itinerary_id: args.p_itinerary_id, user_id: args.p_user_id, role: "admin", only_cohost: true })
      return true
    },
    cohost_remove: (args, user) => {
      const row = table("itinerary_attendees").find((a) => a.itinerary_id === args?.p_itinerary_id && a.user_id === args?.p_user_id && a.role === "admin")
      if (!row || table("itineraries").find((t) => t.id === row.itinerary_id)?.user_id !== user) return false
      if (table("itinerary_invitations").some((v) => v.itinerary_id === row.itinerary_id && v.invitee_id === row.user_id && v.status === "accepted" && !v.removed_at)) row.role = "member"
      else table("itinerary_attendees").splice(table("itinerary_attendees").indexOf(row), 1)
      return true
    },
    cohost_invite: (args, user) => {
      if (table("itineraries").find((t) => t.id === args?.p_itinerary_id)?.user_id !== user) return { __error: { code: "42501", message: "only the owner can pick co-hosts" } }
      const email = String(args.p_email).trim().toLowerCase()
      if (users.find((u) => u.id === user)?.email === email) return { __error: { code: "22023", message: "that is your own address", hint: "own" } }
      const row = { id: randomUUID(), itinerary_id: args.p_itinerary_id, email }
      table("cohost_invites").push(row)
      return row.id
    },
    cohost_invite_cancel: (args) => {
      const row = table("cohost_invites").find((c) => c.id === args?.p_id)
      if (row) row.cancelled_at = new Date().toISOString()
      return Boolean(row)
    },
    // Migration 146: who added and who changed a stop, for people on the plan.
    plan_stop_credits: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      const role = trip && planRole(args, user)
      const answered =
        (user && (isCohost(trip?.id, user) || table("itinerary_attendees").some((a) => a.itinerary_id === trip?.id && a.user_id === user))) ||
        (args?.p_guest_token && table("guest_rsvps").some((r) => r.itinerary_id === trip?.id && r.guest_token === args.p_guest_token && r.response !== "no"))
      if (role !== "owner" && !(role === "group" && answered)) return []
      const name = (id) => String(table("profiles").find((p) => p.id === id)?.name || "someone").split(" ")[0]
      return table("stop_credits")
        .filter((c) => c.itinerary_id === trip.id)
        .map((c) => ({
          activity_id: c.activity_id,
          added_by: c.added_by && c.added_by !== trip.user_id ? name(c.added_by) : null,
          edited_by: role === "owner" && c.edited_by && c.edited_by !== trip.user_id && c.edited_by !== c.added_by ? name(c.edited_by) : null,
        }))
        .filter((c) => c.added_by || c.edited_by)
    },
    cohost_invites_claim: (_args, user) => {
      const me = users.find((u) => u.id === user)
      const mine = me && me.app_metadata?.email_unverified !== true ? table("cohost_invites").filter((c) => c.email === me.email && !c.claimed_at && !c.cancelled_at) : []
      for (const c of mine) {
        c.claimed_at = new Date().toISOString()
        table("itinerary_attendees").push({ id: randomUUID(), itinerary_id: c.itinerary_id, user_id: user, role: "admin", only_cohost: true })
        // Migration 151: and in, unless they had answered.
        const own = table("itinerary_invitations").find((v) => v.itinerary_id === c.itinerary_id && v.invitee_id === user)
        if (!own) table("itinerary_invitations").push({ id: randomUUID(), itinerary_id: c.itinerary_id, invitee_id: user, status: "accepted", joined_via: "owner", created_at: c.claimed_at, updated_at: c.claimed_at })
        else if (own.status === "pending") Object.assign(own, { status: "accepted", updated_at: c.claimed_at })
      }
      return mine.length
    },
    // Migration 151 (story 120): this device's guest answers become the account's, then co-host invites.
    my_answers_settle: (args, user) => {
      if (!user) return 0
      const rows = table("guest_rsvps")
      const mine = rows.filter((g) => args?.p_guest_token && g.guest_token === args.p_guest_token && table("itineraries").find((t) => t.id === g.itinerary_id)?.user_id !== user)
      for (const g of mine) {
        const status = { going: "accepted", maybe: "tentative", no: "declined" }[g.response]
        const own = table("itinerary_invitations").find((v) => v.itinerary_id === g.itinerary_id && v.invitee_id === user)
        if (!own) table("itinerary_invitations").push({ id: randomUUID(), itinerary_id: g.itinerary_id, invitee_id: user, status, joined_via: g.joined_via, held: !!g.held, created_at: g.created_at, updated_at: g.updated_at })
        else if (own.status === "pending" || String(own.updated_at) < String(g.updated_at)) Object.assign(own, { status, updated_at: g.updated_at })
        table("guest_rsvps_adopted").push({ ...g, user_id: user })
        rows.splice(rows.indexOf(g), 1)
      }
      return mine.length + builtIn.cohost_invites_claim(args, user)
    },
    trip_answer_remove: (args, user) => {
      if (args?.p_kind === "guest") return builtIn.guest_rsvp_remove({ p_id: args.p_id }, user)
      const v = table("itinerary_invitations").find((x) => x.id === args?.p_id)
      const trip = v && table("itineraries").find((t) => t.id === v.itinerary_id)
      if (!trip || !user || trip.user_id !== user) return false
      v.removed_at = new Date().toISOString()
      return true
    },
    trip_answer_approve: (args, user) => {
      const row = table(args?.p_kind === "guest" ? "guest_rsvps" : "itinerary_invitations").find((x) => x.id === args?.p_id)
      const trip = row && table("itineraries").find((t) => t.id === row.itinerary_id)
      if (!trip || !user || trip.user_id !== user) return false
      row.held = false
      return true
    },
    trip_set_ask_first: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip || !user || trip.user_id !== user) return { __error: { code: "42501", message: "only the owner can change this" } }
      trip.ask_before_details = args.p_on === true
      return trip.ask_before_details
    },
    guest_rsvp_remove: (args, user) => {
      const rows = table("guest_rsvps")
      const at = rows.findIndex((r) => r.id === args?.p_id)
      if (at < 0) return false
      const trip = table("itineraries").find((t) => t.id === rows[at].itinerary_id)
      if (!trip || !user || trip.user_id !== user) return false
      table("guest_rsvps_removed").push(...rows.splice(at, 1))
      return true
    },
    // Migrations 132 and 137: names go to the owner and to people on the plan
    // who are in or a maybe. Anyone else gets counts and their own answer.
    trip_whos_in: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip) return []
      const listed = trip.show_on_discover === true
      const role = planRole(args, user)
      const inside = role === "owner" || role === "group"
      const rows = [
        ...table("itinerary_invitations")
          .filter((v) => v.itinerary_id === trip.id && ["accepted", "tentative", "declined"].includes(v.status) && !v.removed_at && v.invitee_id !== trip.user_id && counts(v.joined_via, listed))
          .map((v) => ({ first_name: planName(trip.id, v.invitee_id), response: { accepted: "going", tentative: "maybe", declined: "no" }[v.status], held: v.held, user: v.invitee_id })),
        ...table("guest_rsvps").filter((r) => r.itinerary_id === args?.p_itinerary_id && counts(r.joined_via, listed)),
      ]
      const mine = (r) => (r.user ? r.user === user : Boolean(args?.p_guest_token) && r.guest_token === args.p_guest_token)
      // Counts (empty names) for someone who may answer but isn't on the plan.
      if (!role || !(inside || shareOk(trip, args?.p_share_token) || rows.some(mine))) return []
      // Migration 137 (story 69): on the plan is not enough. Names go to the
      // owner, and to someone on the plan who answered "i'm in" or "maybe".
      const named = role === "owner" || (role === "group" && rows.some((r) => mine(r) && !r.held && (r.response === "going" || r.response === "maybe")))
      return rows
        .filter((r) => !r.held || role === "owner" || mine(r))
        .map((r) => ({ first_name: named || mine(r) ? r.first_name : "", response: r.response, is_you: mine(r) }))
    },
    trip_stop_addresses: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip) return []
      const role = planRole(args, user)
      if (role !== "owner" && role !== "group" && !(trip.show_exact_addresses === true && role)) return []
      return table("stop_addresses")
        .filter((a) => a.itinerary_id === trip.id)
        .map((a) => ({ activity_id: a.activity_id, address: a.address }))
    },
    trip_notes: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip) return []
      const role = planRole(args, user)
      if (role !== "owner" && role !== "group" && !(trip.show_notes_public === true && role)) return []
      return [
        ...table("stop_notes")
          .filter((n) => n.itinerary_id === trip.id)
          .map((n) => ({ activity_id: n.activity_id, note: n.note })),
        ...table("plan_notes")
          .filter((n) => n.itinerary_id === trip.id)
          .map((n) => ({ activity_id: null, note: n.note })),
      ]
    },
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, MOCK_URL)
    const chunks = []
    try {
      for await (const chunk of req) chunks.push(chunk)
    } catch {
      // The browser gave up on the request part-way (a cancelled save, a page
      // that was closed). Nothing arrived, so nothing is stored.
      return
    }
    const raw = Buffer.concat(chunks)
    // Uploads to storage are files, not JSON (story 66's cover photos).
    const isFile = url.pathname.startsWith("/storage/v1/object/") && req.method !== "DELETE"
    const text = isFile ? "" : raw.toString()
    const body = text ? JSON.parse(text) : null
    let contentRange = null
    const send = (status, value) => {
      res.writeHead(status, {
        ...(contentRange ? { "content-range": contentRange } : {}),
        "content-type": "application/json",
        "access-control-allow-origin": req.headers.origin || "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "*",
        "access-control-allow-credentials": "true",
        "access-control-expose-headers": "content-range",
      })
      res.end(value === undefined ? "" : JSON.stringify(value))
    }
    if (req.method === "OPTIONS") return send(204)

    if (url.pathname === "/__control") {
      if (req.method === "POST") {
        if (body.reset) {
          tables = {}
          rpcs = {}
          misses = {}
          users = [structuredClone(TEST_USER)]
          otps = {}
          emails = []
          signOuts = []
          providers = {}
          missing = []
          faults = {}
          log = []
          uploads = []
          delayMs = 0
        }
        if (typeof body.delayMs === "number") delayMs = body.delayMs
        for (const [name, rows] of Object.entries(body.seed || {})) table(name).push(...rows)
        Object.assign(rpcs, body.rpc || {})
        Object.assign(providers, body.providers || {})
        if (Array.isArray(body.missing)) missing = body.missing
        if (body.faults) Object.assign(faults, body.faults)
      }
      return send(200, { tables, log, delayMs, users, emails, signOuts, uploads })
    }

    if (delayMs) await new Promise((r) => setTimeout(r, delayMs))

    // A path a test made fail answers 500, as a broken backend would.
    const fault = Object.keys(faults).find((path) => faults[path] && url.pathname === path)
    if (fault) return send(faults[fault], { code: faults[fault], msg: "test fault" })

    // Resend: the email is kept, not sent.
    if (url.pathname === "/emails" && req.method === "POST") {
      emails.push(body)
      return send(200, { id: randomUUID() })
    }

    if (url.pathname.startsWith("/auth/v1/")) {
      if (url.pathname === "/auth/v1/settings") return send(200, { external: { email: true, apple: false, google: false, ...providers } })
      if (url.pathname === "/auth/v1/user") {
        const user = userFor(req)
        if (req.method === "PUT") Object.assign(user.user_metadata, body?.data || {})
        if (req.method === "PUT" && body?.password) user.password = body.password
        return send(200, user)
      }
      if (url.pathname === "/auth/v1/token") {
        const refresh = String(body?.refresh_token || "")
        return send(200, testSession(users.find((u) => refresh === `refresh-${u.id}`) || users[0]))
      }
      if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
        const email = String(body?.email || "").toLowerCase()
        if (users.some((u) => u.email === email)) return send(422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" })
        const user = { id: randomUUID(), aud: "authenticated", role: "authenticated", email, app_metadata: { provider: "email", ...(body.app_metadata || {}) }, user_metadata: body.user_metadata || {}, created_at: new Date().toISOString() }
        users.push(user)
        // The database makes the profile, as its trigger does (migration 113):
        // only a name that was typed, never one made from the email address.
        const handle = email.slice(0, email.indexOf("@")).toLowerCase()
        const typed = (value) => (value && !value.includes("@") && value.trim().toLowerCase() !== handle ? value.trim() : null)
        const name = typed(user.user_metadata.name)
        table("profiles").push({ id: user.id, email, name, username: typed(user.user_metadata.username) })
        table("my_profile").push({ id: user.id, email, name, account_type: "standard" })
        return send(200, user)
      }
      const adminUser = /^\/auth\/v1\/admin\/users\/([^/]+)$/.exec(url.pathname)
      if (adminUser && req.method === "PUT") {
        const user = users.find((u) => u.id === adminUser[1])
        if (!user) return send(404, { code: 404, error_code: "user_not_found", msg: "User not found" })
        Object.assign(user.app_metadata, body?.app_metadata || {})
        Object.assign(user.user_metadata, body?.user_metadata || {})
        return send(200, user)
      }
      if (url.pathname === "/auth/v1/admin/generate_link") {
        const user = users.find((u) => u.email === String(body?.email || "").toLowerCase())
        if (!user) return send(404, { code: 404, error_code: "user_not_found", msg: "User not found" })
        const hashed_token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 24)
        otps[hashed_token] = user.id
        return send(200, { ...user, action_link: `${MOCK_URL}/auth/v1/verify?token=${hashed_token}`, email_otp: "123456", hashed_token, redirect_to: "", verification_type: "magiclink" })
      }
      if (url.pathname === "/auth/v1/verify") {
        const user = users.find((u) => u.id === otps[body?.token_hash])
        if (!user) return send(403, { code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" })
        delete otps[body.token_hash] // works once
        return send(200, testSession(user))
      }
      if (url.pathname === "/auth/v1/logout") {
        signOuts.push({ user: tokenSub(req), scope: url.searchParams.get("scope") })
        return send(204)
      }
      return send(200, {})
    }
    if (url.pathname.startsWith("/storage/v1/")) {
      log.push({ method: req.method, table: "storage", body: { path: url.pathname, bytes: raw.length, ...(body || {}) } })
      // Uploads are kept (as base64) so tests can check what the browser sent (story 64).
      if (isFile && (req.method === "POST" || req.method === "PUT")) uploads.push({ path: url.pathname, type: req.headers["content-type"] || "", size: raw.length, data: raw.toString("base64") })
      return send(200, { Key: "x" })
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.slice("/rest/v1/rpc/".length)
      log.push({ method: "RPC", table: name, body })
      // A canned {__error: {code, message}} answers the way the API does when a function raises.
      if (name in rpcs) {
        if (rpcs[name]?.__error) return send(400, rpcs[name].__error)
        // discover_cards(p_ids) answers only for the ids asked for, in that order, as the real function does.
        if (name === "discover_cards" && Array.isArray(rpcs[name]) && Array.isArray(body?.p_ids)) {
          return send(200, body.p_ids.map((id) => rpcs[name].find((row) => row.id === id)).filter(Boolean))
        }
        return send(200, rpcs[name])
      }
      const result = builtIn[name] ? builtIn[name](body, tokenSub(req)) : null
      return result?.__error ? send(400, result.__error) : send(200, result)
    }

    if (url.pathname.startsWith("/rest/v1/")) {
      const name = url.pathname.slice("/rest/v1/".length)
      if (missing.includes(name)) {
        log.push({ method: req.method, table: name, body, missing: true })
        return send(404, { code: "PGRST205", message: `Could not find the table 'public.${name}' in the schema cache` })
      }
      const rows = table(name)
      const filters = [...url.searchParams.entries()].filter(([key]) => !RESERVED.has(key))
      const single = (req.headers.accept || "").includes("vnd.pgrst.object")
      const wantsRows = (req.headers.prefer || "").includes("return=representation")
      const reply = (found, status = 200) => {
        if (!single) return send(status, found)
        if (found.length === 1) return send(status, found[0])
        return send(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${found.length} rows` })
      }
      log.push({ method: req.method, table: name, body })
      if (req.method === "GET" || req.method === "HEAD") {
        const found = rows.filter((row) => matches(row, filters))
        // select(..., { count: "exact", head: true }) reads the total from content-range.
        if ((req.headers.prefer || "").includes("count=exact")) contentRange = `${found.length ? `0-${found.length - 1}` : "*"}/${found.length}`
        if (req.method === "HEAD") return send(200)
        return reply(found)
      }
      if (req.method === "POST") {
        const merge = (req.headers.prefer || "").includes("resolution=merge-duplicates")
        const added = (Array.isArray(body) ? body : [body]).map((row) => {
          const existing = merge && row.id ? rows.find((r) => r.id === row.id) : null
          if (existing) return Object.assign(existing, row)
          const fresh = { id: randomUUID(), created_at: new Date().toISOString(), ...(name === "pending_plans" ? { token: randomUUID().replace(/-/g, "") } : {}), ...row }
          rows.push(fresh)
          // Migration 145: who added a stop.
          if (name === "activities") table("stop_credits").push({ activity_id: fresh.id, itinerary_id: fresh.itinerary_id, added_by: tokenSub(req) })
          return fresh
        })
        return wantsRows ? reply(added, 201) : send(201)
      }
      if (req.method === "PATCH") {
        const found = rows.filter((row) => matches(row, filters))
        for (const row of found) Object.assign(row, body)
        // my_profile is a view of profiles in the real database.
        if (name === "profiles") for (const row of found) Object.assign(table("my_profile").find((mine) => mine.id === row.id) || {}, body)
        return wantsRows ? reply(found) : send(204)
      }
      if (req.method === "DELETE") {
        const found = rows.filter((row) => matches(row, filters))
        tables[name] = rows.filter((row) => !found.includes(row))
        return wantsRows ? reply(found) : send(204)
      }
    }
    send(404, { message: "not mocked" })
  })
  return new Promise((resolve) => server.listen(MOCK_PORT, "127.0.0.1", () => resolve(server)))
}

if ((process.argv[1] || "").endsWith("mock-supabase.mjs")) {
  startMock().then(() => console.log(`mock supabase on ${MOCK_URL}`))
}
