import type { Metadata } from "next"
import { LegalPage } from "@/components/legal-page"
import { PRIVACY } from "@/lib/legal/privacy"

/** Re-render daily so the 30-day "what changed" note comes down on time. */
export const revalidate = 86400

export const metadata: Metadata = {
  title: "privacy policy · tinerary",
  description: "what tinerary collects, who sees it, the emails we send, and how to delete things.",
}

export default function PrivacyPolicyPage() {
  return <LegalPage doc={PRIVACY} />
}
