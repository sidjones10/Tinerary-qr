import { createClient } from "@/lib/supabase/server"
import { withDefaults, type SiteContent } from "@/lib/site-content"

/** Read editable copy on the server, fresh on each request. */
export async function getSiteContent(keys: string[]): Promise<Record<string, SiteContent>> {
  try {
    const supabase = await createClient()
    const { data } = await supabase.from("site_content").select("key, title, body").in("key", keys)
    return withDefaults(keys, data as SiteContent[] | null)
  } catch {
    return withDefaults(keys, null)
  }
}
