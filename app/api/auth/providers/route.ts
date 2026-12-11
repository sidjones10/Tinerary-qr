import { NextResponse } from "next/server"

/**
 * Which "continue with …" buttons to show: only the ones Supabase has
 * switched on, so nobody is offered a button that leads to an error page.
 */
export const dynamic = "force-dynamic"

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const off = { apple: false, google: false }
  if (!url || !key) return NextResponse.json(off)
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/auth/v1/settings`, { headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(3000) })
    if (!res.ok) return NextResponse.json(off)
    const settings = await res.json()
    return NextResponse.json({ apple: settings?.external?.apple === true, google: settings?.external?.google === true })
  } catch {
    return NextResponse.json(off)
  }
}
