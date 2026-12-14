import { assetLinks } from "@/lib/android-app"

/**
 * Story 106: Digital Asset Links for the Play Store app. Android fetches this
 * from www.tinerary.com to trust the app (no browser bar, links open in it).
 * It must be served as JSON with no redirect; proxy.ts leaves .well-known alone.
 */
export const dynamic = "force-static"

export function GET() {
  return Response.json(assetLinks(), {
    headers: { "Cache-Control": "public, max-age=3600" },
  })
}
