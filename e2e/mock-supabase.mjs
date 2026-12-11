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
export function testSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: TEST_USER.id, exp, role: "authenticated", email: TEST_USER.email, aud: "authenticated" })}.sig`
  return { access_token, refresh_token: "refresh", token_type: "bearer", expires_in: 3600 * 24, expires_at: exp, user: TEST_USER }
}

/** The cookie @supabase/ssr reads the session from. */
export function sessionCookie() {
  return { name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(testSession())).toString("base64url")}` }
}

function matches(row, filters) {
  return filters.every(([column, expr]) => {
    const dot = expr.indexOf(".")
    const op = expr.slice(0, dot)
    const raw = expr.slice(dot + 1)
    const value = row[column]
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
  let misses = {}
  const table = (name) => (tables[name] ||= [])

  // The two link functions of supabase/migrations/105_private_links.sql,
  // worked out from the seeded trips unless a test gives a fixed answer.
  const resolveLink = (slug) => {
    const value = String(slug || "").toLowerCase()
    return table("itineraries").find((row) => row.slug === value || row.link_token === value)?.id ?? null
  }
  const builtIn = {
    resolve_trip_slug: (args) => resolveLink(args?.p_slug),
    trip_link_gate: (args) => {
      const key = String(args?.p_key)
      if ((misses[key] || 0) >= 20) return false
      if (!resolveLink(args?.p_slug)) misses[key] = (misses[key] || 0) + 1
      return true
    },
    // Guest answers, with the rule of migration 108: first names are only
    // given to a device that has answered this trip itself.
    guest_rsvp_respond: (args) => {
      const rows = table("guest_rsvps")
      const mine = rows.find((r) => r.itinerary_id === args?.p_itinerary_id && r.guest_token === args?.p_guest_token)
      if (mine) Object.assign(mine, { first_name: args.p_first_name, response: args.p_response })
      else rows.push({ itinerary_id: args.p_itinerary_id, guest_token: args.p_guest_token, first_name: args.p_first_name, response: args.p_response })
      return [{ first_name: args.p_first_name, response: args.p_response }]
    },
    trip_whos_in: (args) => {
      const rows = table("guest_rsvps").filter((r) => r.itinerary_id === args?.p_itinerary_id)
      const onPlan = Boolean(args?.p_guest_token) && rows.some((r) => r.guest_token === args.p_guest_token)
      return rows.map((r) => {
        const isYou = Boolean(args?.p_guest_token) && r.guest_token === args.p_guest_token
        return { first_name: onPlan || isYou ? r.first_name : "", response: r.response, is_you: isYou }
      })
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
    const text = Buffer.concat(chunks).toString()
    const body = text ? JSON.parse(text) : null
    const send = (status, value) => {
      res.writeHead(status, {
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
          log = []
          delayMs = 0
        }
        if (typeof body.delayMs === "number") delayMs = body.delayMs
        for (const [name, rows] of Object.entries(body.seed || {})) table(name).push(...rows)
        Object.assign(rpcs, body.rpc || {})
      }
      return send(200, { tables, log, delayMs })
    }

    if (delayMs) await new Promise((r) => setTimeout(r, delayMs))

    if (url.pathname.startsWith("/auth/v1/")) {
      if (url.pathname === "/auth/v1/user") return send(200, TEST_USER)
      if (url.pathname === "/auth/v1/token") return send(200, testSession())
      return send(200, {})
    }
    if (url.pathname.startsWith("/storage/v1/")) return send(200, { Key: "x" })
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.slice("/rest/v1/rpc/".length)
      if (name in rpcs) return send(200, rpcs[name])
      return send(200, builtIn[name] ? builtIn[name](body) : null)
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
      if (req.method === "GET" || req.method === "HEAD") return reply(rows.filter((row) => matches(row, filters)))
      if (req.method === "POST") {
        const merge = (req.headers.prefer || "").includes("resolution=merge-duplicates")
        const added = (Array.isArray(body) ? body : [body]).map((row) => {
          const existing = merge && row.id ? rows.find((r) => r.id === row.id) : null
          if (existing) return Object.assign(existing, row)
          const fresh = { id: randomUUID(), created_at: new Date().toISOString(), ...row }
          rows.push(fresh)
          return fresh
        })
        return wantsRows ? reply(added, 201) : send(201)
      }
      if (req.method === "PATCH") {
        const found = rows.filter((row) => matches(row, filters))
        for (const row of found) Object.assign(row, body)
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
