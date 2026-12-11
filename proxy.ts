import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { createClient } from "@/utils/supabase/middleware"
import { PHASE_2_ENABLED, PHASE_2_ROUTES } from "@/lib/phase2"
import { needsUser, PROTECTED_ROUTES } from "@/lib/proxy-routes"
import { createRedirect, createRedirectsToStart, START_HREF } from "@/lib/start-flow"
import { linkSlug, tooManyTriesResponse, tripLinkAllowed } from "@/lib/trip-link-gate"

// Routes that require authentication
const protectedRoutes = PROTECTED_ROUTES

// Admin email whitelist (matches admin-auth-guard.tsx)
const ADMIN_EMAILS = [
  process.env.NEXT_PUBLIC_ADMIN_EMAIL,
].filter(Boolean)

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname

  // /p/<link>: an address that keeps trying links that lead nowhere waits.
  const slug = linkSlug(path)
  if (slug !== null && !(await tripLinkAllowed(req.headers, slug))) {
    return tooManyTriesResponse()
  }

  // Only pages that turn people away wait on Supabase to say who this is.
  // Home, a shared trip and the rest are sent straight away.
  const { supabase, response, user } = await createClient(req, { verify: needsUser(path) })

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

      // Check admin status: email whitelist + database role
      const isAdminEmail = ADMIN_EMAILS.includes(user.email || "")

      let isAdmin = isAdminEmail
      if (!isAdmin) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("is_admin, role")
          .eq("id", user.id)
          .single()

        isAdmin = profile?.is_admin === true || profile?.role === "admin"
      }

      if (!isAdmin) {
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
  ],
}
