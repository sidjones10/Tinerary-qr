/**
 * Story 94: "save" and "steal" ask a signed-out visitor for an email address
 * and nothing more, then come back to the plan with the save or steal done.
 *
 * Both live on a page of their own (/save/<id>, /steal/<id>) that does the
 * work once someone is signed in. Signed out, that page asks for the email
 * address; the emailed link, or the on-the-spot sign-in for a new address,
 * comes back to the same page, which then finishes the job.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A same-site path and nothing else. */
function sitePath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null
  return raw
}

/** Where "save" points for someone signed out: the save page, which comes back to `back`. */
export function saveHref(tripId: string, back: string): string {
  const to = sitePath(back)
  return `/save/${tripId}${to ? `?back=${encodeURIComponent(to)}` : ""}`
}

/** Where the save page returns to: the plan it was opened from, or the plan's own page. */
export function saveReturnPath(tripId: string, back: string | null | undefined): string {
  return sitePath(back) ?? `/event/${tripId}`
}

/**
 * The only places the email step will send someone back to: a save or steal
 * page for a real plan id. Anything else is refused, so the step can't be
 * used to sign someone in and drop them somewhere else.
 */
export function continueNext(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  let url: URL
  try {
    url = new URL(raw, "https://tinerary.invalid")
  } catch {
    return null
  }
  if (url.origin !== "https://tinerary.invalid" || !sitePath(raw)) return null
  const [, action, id, ...rest] = url.pathname.split("/")
  if (rest.length || !UUID.test(id || "")) return null
  if (action === "steal") {
    return url.searchParams.get("again") === "1" ? `/steal/${id}?again=1` : `/steal/${id}`
  }
  if (action === "save") return saveHref(id, url.searchParams.get("back") || "")
  return null
}

/** What the email step is for: it sets the heading, the button and the email. */
export function continueAction(next: string): "save" | "steal" {
  return next.startsWith("/save/") ? "save" : "steal"
}
