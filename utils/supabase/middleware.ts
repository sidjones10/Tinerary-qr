import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { tokenLevel } from "@/lib/two-step"
import { SHARED_COOKIE, cookieOptionsFor } from "@/lib/shared-device"

/**
 * `verify: true` asks Supabase who the visitor is, for a page that turns
 * people away. `verify: false` is for pages anyone may open: the session is
 * read from the cookie, and Supabase is only called when the token has run
 * out and needs renewing, so the page is not held up behind a round trip.
 */
export async function createClient(request: NextRequest, { verify = true }: { verify?: boolean } = {}) {
  // Create an unmodified response
  let supabaseResponse = NextResponse.next({
    request,
  })
  // Story 102: on a shared device a renewed sign-in stays a session cookie.
  const shared = request.cookies.get(SHARED_COOKIE)?.value === "1"

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            // Update the request cookies for the current request
            request.cookies.set({
              name,
              value,
              ...options,
            })
            // Update the response cookies to persist changes
            supabaseResponse = NextResponse.next({
              request,
            })
            supabaseResponse.cookies.set({
              name,
              value,
              ...cookieOptionsFor(shared, options ?? {}),
            })
          })
        },
      },
    }
  )

  // IMPORTANT: Refresh session if expired - this prevents auth issues
  // Using getUser() instead of getSession() to validate the JWT token
  if (!verify) {
    // Still renews an expired session and writes the new cookies.
    await supabase.auth.getSession()
    return { supabase, response: supabaseResponse, user: null, level: null }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // getUser() has just had Supabase check this same token, so what it says
  // about the code step ("aal2" once a code was entered) can be relied on.
  const { data } = await supabase.auth.getSession()
  const level = user ? tokenLevel(data.session?.access_token) : null

  return { supabase, response: supabaseResponse, user, level }
}