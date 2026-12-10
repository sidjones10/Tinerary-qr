import { redirect } from "next/navigation"
import { createRedirect } from "@/lib/start-flow"

/**
 * The old create form is gone. Making something starts at /start, and an old
 * address for a draft or a trip opens it in step 3.
 */
export default async function CreatePage({ searchParams }: { searchParams: Promise<{ draftId?: string | string[]; stolen?: string | string[] }> }) {
  const params = await searchParams
  const id = Array.isArray(params.draftId) ? params.draftId[0] : params.draftId
  redirect(createRedirect(id, params.stolen === "1"))
}
