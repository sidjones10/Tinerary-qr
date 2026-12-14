import type { Metadata } from "next"
import { LegalPage } from "@/components/legal-page"
import { TERMS } from "@/lib/legal/terms"

/** Re-render daily so the 30-day "what changed" note comes down on time. */
export const revalidate = 86400

export const metadata: Metadata = {
  title: "terms of service · tinerary",
  description: "the rules for using tinerary, which is free.",
}

export default function TermsOfServicePage() {
  return <LegalPage doc={TERMS} />
}
