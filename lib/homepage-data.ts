import type { SupabaseClient } from "@supabase/supabase-js"
import type { HomepageFeaturedRow } from "@/lib/homepage"

/**
 * The plans featured on the homepage that still may be (homepage_featured(),
 * migration 133), in Sid's order. Before the migration is applied, or if the
 * read fails, there are none: the page shows no featured section rather than
 * an empty box.
 */
export async function fetchHomepageFeatured(client: SupabaseClient<any, any, any>): Promise<HomepageFeaturedRow[]> {
  try {
    const { data, error } = await client.rpc("homepage_featured")
    if (error || !Array.isArray(data)) return []
    return data as HomepageFeaturedRow[]
  } catch {
    return []
  }
}
