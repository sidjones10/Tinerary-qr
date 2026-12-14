import type { Metadata } from "next"
import { ExplorePage } from "@/components/explore/explore-page"

const TITLE = "explore trips and nights out by place and interest"
const DESCRIPTION = "looking for something specific? search trips and nights out by name, place or stop."

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // ?q=, ?interest= and ?place= are views of this one page.
  alternates: { canonical: "/explore" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/explore", siteName: "Tinerary", type: "website" },
}

export default function Page() {
  return <ExplorePage />
}
