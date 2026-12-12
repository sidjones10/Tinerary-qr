import { ImageResponse } from "next/og"
import { createClient } from "@supabase/supabase-js"
import { HOME_TITLE, featuredCards, type HomepageFeaturedRow } from "@/lib/homepage"
import { getEnv } from "@/lib/env-validation"

/**
 * Story 98: the homepage's link preview. The first featured plan's cover,
 * with the page title on the brand gradient beside it. With nothing
 * featured, the gradient and the title alone. Reads homepage_featured()
 * (migration 133) as a visitor would.
 */
export async function GET() {
  let photo: string | null = null
  try {
    const env = getEnv()
    const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false },
    })
    const { data } = await client.rpc("homepage_featured")
    const first = featuredCards((data ?? []) as HomepageFeaturedRow[])[0]
    // The 960-wide homepage copy when there is one: smaller to fetch than the cover.
    const row = (data ?? []).find((r: HomepageFeaturedRow) => r.id === first?.id) as HomepageFeaturedRow | undefined
    photo = row?.card_url_2x || first?.image.src || null
  } catch {
    photo = null
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          color: "#1f1420",
          // The brand gradient carries ink text (6.8:1 or better along the ramp).
          backgroundImage: "linear-gradient(135deg, #ff6fa5 0%, #ff9a4d 100%)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, flex: 1 }}>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>tinerary</div>
          <div style={{ display: "flex", fontSize: photo ? 60 : 76, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1 }}>
            {HOME_TITLE}
          </div>
        </div>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" width={504} height={630} style={{ width: 504, height: 630, objectFit: "cover" }} />
        ) : null}
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" },
    },
  )
}
