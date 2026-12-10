"use client"

import { useParams } from "next/navigation"
import { PublicProfile } from "@/components/public-profile"

/** A person's public profile, at a stable URL. The same page for guests, members and the owner. */
export default function UserProfilePage() {
  const params = useParams()
  return <PublicProfile userId={params.id as string} />
}
