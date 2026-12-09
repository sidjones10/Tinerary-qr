import type { Metadata } from "next"
import { tripMetadata } from "@/lib/trip-metadata"

/**
 * Per-trip share metadata for the /event/[id] address. A public trip
 * redirects to /p/[slug] before this is used; it stays for the cases that do
 * not redirect, and points the canonical link at the short address.
 */
interface LayoutParams {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: LayoutParams): Promise<Metadata> {
  const { id } = await params
  return tripMetadata(id)
}

export default function EventLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
