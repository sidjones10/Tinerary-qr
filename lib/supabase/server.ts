import { createServerClient } from "@supabase/ssr"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import { getEnv } from "@/lib/env-validation"
import { SHARED_COOKIE, cookieOptionsFor } from "@/lib/shared-device"

/**
 * `shared`: sign-in cookies written here last only for this browser session
 * (story 102, "this is a shared device"). Left out, it follows the device's
 * own choice, kept in SHARED_COOKIE.
 */
export async function createClient({ shared }: { shared?: boolean } = {}) {
  const env = getEnv()
  const cookieStore = await cookies()
  const sessionOnly = shared ?? cookieStore.get(SHARED_COOKIE)?.value === "1"

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, cookieOptionsFor(sessionOnly, options ?? {}))
          })
        } catch (error) {
          // The `setAll` method was called from a Server Component.
          // This can be ignored if you have middleware refreshing
          // user sessions.
        }
      },
    },
  })
}

/**
 * Create a Supabase client using the service role key.
 * Bypasses RLS — use only for server-to-server operations (cron jobs, webhooks).
 */
export function createServiceRoleClient() {
  const env = getEnv()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set")
  }
  return createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceRoleKey)
}
