/**
 * Discover's state in the link, so back works, a refresh stays put and the
 * link can be shared: ?place=amsterdam&from=<plan id> is place mode, entered
 * from that plan. Every other param (such as ?view= or ?tab=) is kept as is.
 */
export interface DiscoverParams {
  /** The place's town as it goes in a link ("new-york"), or null for the everything feed. */
  place: string | null
  /** The plan place mode was entered from. */
  from: string | null
}

export function readDiscoverParams(search: Pick<URLSearchParams, "get">): DiscoverParams {
  const place = (search.get("place") ?? "").trim()
  if (!place) return { place: null, from: null }
  return { place, from: (search.get("from") ?? "").trim() || null }
}

/** The same page with place mode set (a town and the plan entered from) or cleared (place: null). */
export function discoverHref(
  pathname: string,
  current: Pick<URLSearchParams, "toString">,
  next: { place: string | null; from?: string | null },
): string {
  const params = new URLSearchParams(current.toString())
  params.delete("place")
  params.delete("from")
  if (next.place) {
    params.set("place", next.place.trim().replace(/\s+/g, "-"))
    if (next.from) params.set("from", next.from)
  }
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}
