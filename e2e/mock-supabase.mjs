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
  const onTrip = (id, user) => {
    if (!user) return false
    const trip = table("itineraries").find((t) => t.id === id)
    return (
      !!trip &&
      (trip.user_id === user ||
        table("itinerary_attendees").some((a) => a.itinerary_id === id && a.user_id === user) ||
        table("itinerary_invitations").some((v) => v.itinerary_id === id && v.invitee_id === user))
    )
  }
  const builtIn = {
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
    // Guest answers.
    guest_rsvp_respond: (args) => {
      // Migration 112: no answers while the owner has them turned off.
      const plan = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (plan?.invitations_enabled === false) return { __error: { code: "42501", message: "This plan is not taking answers." } }
      const rows = table("guest_rsvps")
      const name = String(args?.p_first_name ?? "").replace(/\s+/g, " ").trim()
      const mine = rows.find((r) => r.itinerary_id === args?.p_itinerary_id && r.guest_token === args?.p_guest_token)
      if (mine) Object.assign(mine, { first_name: name, response: args.p_response })
      else rows.push({ id: randomUUID(), itinerary_id: args.p_itinerary_id, guest_token: args.p_guest_token, first_name: name, response: args.p_response })
      return [{ first_name: name, response: args.p_response }]
    },
    // The organiser's list and removal of migration 109. Only the trip's
    // owner gets rows; a removed answer moves to guest_rsvps_removed.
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
    guest_rsvp_remove: (args, user) => {
      const rows = table("guest_rsvps")
      const at = rows.findIndex((r) => r.id === args?.p_id)
      if (at < 0) return false
      const trip = table("itineraries").find((t) => t.id === rows[at].itinerary_id)
      if (!trip || !user || trip.user_id !== user) return false
      table("guest_rsvps_removed").push(...rows.splice(at, 1))
      return true
    },
    // The rule of migration 110: names go to the trip's owner and to a
    // device that answered in or maybe. Everyone else gets empty names.
    trip_whos_in: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      const rows = table("guest_rsvps").filter((r) => r.itinerary_id === args?.p_itinerary_id)
      const mine = (r) => Boolean(args?.p_guest_token) && r.guest_token === args.p_guest_token
      const entitled = Boolean(trip && user && trip.user_id === user) || rows.some((r) => mine(r) && r.response !== "no")
      return rows.map((r) => ({ first_name: entitled || mine(r) ? r.first_name : "", response: r.response, is_you: mine(r) }))
    },
    // The rule of migration 123: exact stop addresses go to the owner, people
    // who said in or maybe, and everyone on a plan not on discover or whose
    // owner shows them to everyone.
    trip_stop_addresses: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip) return []
      const onPlan =
        Boolean(user && trip.user_id === user) ||
        table("guest_rsvps").some(
          (r) => r.itinerary_id === trip.id && args?.p_guest_token && r.guest_token === args.p_guest_token && r.response !== "no",
        ) ||
        table("itinerary_invitations").some(
          (v) => v.itinerary_id === trip.id && user && v.invitee_id === user && ["accepted", "tentative"].includes(v.status),
        )
      if (!onPlan && trip.show_on_discover === true && trip.show_exact_addresses !== true) return []
      return table("stop_addresses")
        .filter((a) => a.itinerary_id === trip.id)
        .map((a) => ({ activity_id: a.activity_id, address: a.address }))
    },
    // The rule of migration 130: notes go to the owner, people who said in
    // or maybe, and everyone on a plan not on discover or whose owner shows
    // them to everyone.
    trip_notes: (args, user) => {
      const trip = table("itineraries").find((t) => t.id === args?.p_itinerary_id)
      if (!trip) return []
      const onPlan =
        Boolean(user && trip.user_id === user) ||
        table("guest_rsvps").some(
          (r) => r.itinerary_id === trip.id && args?.p_guest_token && r.guest_token === args.p_guest_token && r.response !== "no",
        ) ||
        table("itinerary_invitations").some(
          (v) => v.itinerary_id === trip.id && user && v.invitee_id === user && ["accepted", "tentative"].includes(v.status),
        )
      if (!onPlan && trip.show_on_discover === true && trip.show_notes_public !== true) return []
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
          log = []
          uploads = []
          delayMs = 0
        }
        if (typeof body.delayMs === "number") delayMs = body.delayMs
        for (const [name, rows] of Object.entries(body.seed || {})) table(name).push(...rows)
        Object.assign(rpcs, body.rpc || {})
        Object.assign(providers, body.providers || {})
      }
      return send(200, { tables, log, delayMs, users, emails, signOuts, uploads })
    }

    if (delayMs) await new Promise((r) => setTimeout(r, delayMs))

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
