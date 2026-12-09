import { ImageResponse } from "next/og"
import { getPublicTripForSharing } from "@/lib/trip-share"

/**
 * Link-preview image for a trip that has no cover photo: the brand gradient
 * with the trip's title, place and dates. Trips with a cover use the cover.
 * Private or missing trips get the same card with the site name only, so the
 * image never reveals anything the trip page would not.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const trip = await getPublicTripForSharing(id)

  const title = trip?.title ?? "Tinerary"
  const subtitle = trip ? [trip.location, trip.dateRange].filter(Boolean).join("  ·  ") : ""

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          color: "#1f1420",
          // The brand gradient carries ink text (7.4:1 or better along the ramp).
          backgroundImage: "linear-gradient(135deg, #ff6fa5 0%, #ff9a4d 100%)",
        }}
      >
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>tinerary</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: title.length > 40 ? 64 : 84, fontWeight: 700, lineHeight: 1.1 }}>
            {title.length > 90 ? `${title.slice(0, 87)}…` : title}
          </div>
          {subtitle ? <div style={{ display: "flex", marginTop: 28, fontSize: 38 }}>{subtitle}</div> : null}
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" },
    },
  )
}
