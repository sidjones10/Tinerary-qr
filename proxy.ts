import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { createClient } from "@/utils/supabase/middleware"
import { PHASE_2_ENABLED, PHASE_2_ROUTES } from "@/lib/phase2"
import { needsUser, PROTECTED_ROUTES } from "@/lib/proxy-routes"
import { createRedirect, createRedirectsToStart, START_HREF } from "@/lib/start-flow"
import {
  ADMIN_DOOR_COOKIE,
  ADMIN_DOOR_MAX_AGE,
  adminDoor,
  cameThroughDoor,
  doorCookieValue,
  isAdminApi,
  isAdminDoor,
  isAdminPage,
} from "@/lib/admin-door"
import { codeHref, needsCode } from "@/lib/two-step"
import { linkSlug, tooManyTriesResponse, tripLinkAllowed } from "@/lib/trip-link-gate"

// Routes that require authentication
const protectedRoutes = PROTECTED_ROUTES

/** The site's own "not found" page, at the address that was asked for. */
function notFoundPage(req: NextRequest) {
  return NextResponse.rewrite(new URL("/no-such-page/here", req.url))
}

/** Admin status comes from the database only, as in lib/auth/require-admin.ts. */
async function isAdminUser(supabase: Awaited<ReturnType<typeof createClient>>["supabase"], userId: string) {
  const { data: profile } = await supabase.from("profiles").select("is_admin, role").eq("id", userId).single()
  return profile?.is_admin === true || profile?.role === "admin"
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname

  // /p/<link>: an address that keeps trying links that lead nowhere waits.
  const slug = linkSlug(path)
  if (slug !== null && !(await tripLinkAllowed(req.headers, slug))) {
    return tooManyTriesResponse()
  }

  // The admin area's private address: see lib/admin-door.ts.
  const door = adminDoor()
  if (door && isAdminDoor(path, door)) {
    const res = NextResponse.redirect(new URL("/admin", req.url))
    res.headers.set("Cache-Control", "no-store")
    res.cookies.set(ADMIN_DOOR_COOKIE, await doorCookieValue(door), {
      httpOnly: true,
      secure: req.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: ADMIN_DOOR_MAX_AGE,
    })
    return res
  }
  if (isAdminApi(path)) {
    // Each route still checks for itself that the caller is an admin.
    if (!(await cameThroughDoor(req.cookies.get(ADMIN_DOOR_COOKIE)?.value, door))) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    const { response, user, level } = await createClient(req)
    if (user && needsCode({ level, factors: user.factors, admin: true })) {
      return NextResponse.json({ error: "Enter the code from your authenticator app first" }, { status: 403 })
    }
    return response
  }
  if (isAdminPage(path) && !(await cameThroughDoor(req.cookies.get(ADMIN_DOOR_COOKIE)?.value, door))) {
    return notFoundPage(req)
  }

  // Only pages that turn people away wait on Supabase to say who this is.
  // Home, a shared trip and the rest are sent straight away.
  const { supabase, response, user, level } = await createClient(req, { verify: needsUser(path) })

  // One way in to create: the old form only stays for opening an existing
  // draft. Everything else starts at /start, signed in or not.
  if (createRedirectsToStart(path, req.nextUrl.searchParams.get("draftId"))) {
    return NextResponse.redirect(new URL(START_HREF, req.url))
  }

  // Check if the path is a protected route
  const isProtectedRoute = protectedRoutes.some((route) => path.startsWith(route))

  // If it's a protected route and user is not authenticated
  if (isProtectedRoute && !user) {
    // Store the URL they were trying to access
    const redirectUrl = new URL("/auth", req.url)
    // An old /create address for a draft or a trip comes back to step 3 with its id.
    const draftId = req.nextUrl.searchParams.get("draftId")
    redirectUrl.searchParams.set(
      "redirectTo",
      path.replace(/\/+$/, "") === "/create" && draftId ? createRedirect(draftId, req.nextUrl.searchParams.get("stolen") === "1") : path,
    )
    return NextResponse.redirect(redirectUrl)
  }

  // If user is already logged in and trying to access login/signup
  if (path === "/auth" && user) {
    return NextResponse.redirect(new URL("/dashboard", req.url))
  }

  // Admin pages: signed out goes to sign in, anyone but an admin is told
  // there is no such page.
  if (isAdminPage(path)) {
    if (!user) {
      const redirectUrl = new URL("/auth", req.url)
      redirectUrl.searchParams.set("redirectTo", path)
      return NextResponse.redirect(redirectUrl)
    }
    if (!(await isAdminUser(supabase, user.id))) return notFoundPage(req)
    if (needsCode({ level, factors: user.factors, admin: true })) {
      return NextResponse.redirect(new URL(codeHref(path + req.nextUrl.search), req.url))
    }
  }

  // Someone who turned on two-step sign-in gives their code before any
  // signed-in page opens. This covers every way in: password, link, Google.
  if (user && needsCode({ level, factors: user.factors, admin: false })) {
    return NextResponse.redirect(new URL(codeHref(path + req.nextUrl.search), req.url))
  }

  // Phase 2 route gating: when disabled, only admins can access Phase 2 pages
  if (!PHASE_2_ENABLED) {
    const isPhase2Route = PHASE_2_ROUTES.some((route) => path.startsWith(route))

    if (isPhase2Route) {
      // Not logged in — redirect to auth
      if (!user) {
        const redirectUrl = new URL("/auth", req.url)
        redirectUrl.searchParams.set("redirectTo", path)
        return NextResponse.redirect(redirectUrl)
      }

      if (!(await isAdminUser(supabase, user.id))) {
        return NextResponse.redirect(new URL("/dashboard", req.url))
      }
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     * - api routes that handle their own auth
     * - .well-known (assetlinks.json for the Play Store TWA; Google's
     *   verifier fetches it, and it must not cost a session lookup)
     */
    "/((?!_next/static|_next/image|favicon.ico|public|api|\\.well-known).*)",
    // The admin routes are the exception among api routes: see lib/admin-door.ts.
    "/api/admin/:path*",
  ],
}
