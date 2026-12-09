/**
 * /event/[id] when the database returns no row.
 *
 * Row-level security hides a trip instead of refusing it, so a trip the
 * viewer may not see (private, or public from a profile they cannot view)
 * arrives as zero rows. The page must show its not-found state for that, and
 * must never show the database's own wording for any failure.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import * as fs from "fs"
import * as path from "path"
import {
  loadTripRow,
  tripLoadMessage,
  TripLoadError,
  TripNotFoundError,
  TRIP_LOAD_FAILED_MESSAGE,
} from "@/lib/event-load"

const ID = "6b300c18-64ff-4270-b6e4-c0490feb4f5d"

/** A stand-in for the Supabase query chain that records what was called. */
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: string[] = []
  const query: any = {
    select: () => (calls.push("select"), query),
    eq: (column: string, value: string) => (calls.push(`eq:${column}=${value}`), query),
    maybeSingle: async () => (calls.push("maybeSingle"), result),
    single: async () => {
      calls.push("single")
      // What PostgREST answers .single() with when there is no row.
      return {
        data: null,
        error: { code: "PGRST116", message: "Cannot coerce the result to a single JSON object" },
      }
    },
  }
  return { calls, from: (table: string) => (calls.push(`from:${table}`), query) }
}

afterEach(() => vi.restoreAllMocks())

describe("loading the trip behind /event/[id]", () => {
  it("returns the row when there is one", async () => {
    const row = { id: ID, title: "bahamas" }
    const client = fakeClient({ data: row, error: null })
    await expect(loadTripRow(client, ID)).resolves.toBe(row)
    expect(client.calls).toEqual(["from:itineraries", "select", `eq:id=${ID}`, "maybeSingle"])
  })

  it("treats no row as not found, not as an error", async () => {
    const client = fakeClient({ data: null, error: null })
    await expect(loadTripRow(client, ID)).rejects.toBeInstanceOf(TripNotFoundError)
    expect(client.calls).not.toContain("single")
  })

  it("never passes a database message on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const client = fakeClient({
      data: null,
      error: { code: "42501", message: "permission denied for table itineraries" },
    })
    const err = await loadTripRow(client, ID).catch((e) => e)
    expect(err).toBeInstanceOf(TripLoadError)
    expect(err.message).toBe(TRIP_LOAD_FAILED_MESSAGE)
    expect(tripLoadMessage(err)).toBe(TRIP_LOAD_FAILED_MESSAGE)
  })

  it("gives the same safe message for any other failure", () => {
    expect(tripLoadMessage(new Error("Cannot coerce the result to a single JSON object"))).toBe(
      TRIP_LOAD_FAILED_MESSAGE,
    )
    expect(tripLoadMessage(undefined)).toBe(TRIP_LOAD_FAILED_MESSAGE)
  })

  it("says trip, never itinerary, in what a visitor reads", () => {
    expect(TRIP_LOAD_FAILED_MESSAGE).not.toMatch(/itinerar/i)
    expect(new TripNotFoundError().message).not.toMatch(/itinerar/i)
  })
})

describe("the event page", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../components/trip-page-client.tsx"), "utf8")

  it("loads the trip through loadTripRow and shows not-found for a missing row", () => {
    expect(source).toContain("await loadTripRow(supabase, id)")
    expect(source).toMatch(/err instanceof TripNotFoundError\)\s*\{\s*setNotFound\(true\)/)
    expect(source).not.toMatch(/\.single\(\)/)
  })

  it("only ever puts the safe message in its error state", () => {
    const setErrorCalls = source.match(/setError\(([^)]*\)?)\)/g) ?? []
    expect(setErrorCalls.sort()).toEqual(["setError(null)", "setError(tripLoadMessage(err))"])
    expect(source).not.toMatch(/setError\(err\.message/)
  })
})
