/**
 * Environment variable validation
 * Validates required environment variables at startup
 */

export interface EnvConfig {
  NEXT_PUBLIC_SUPABASE_URL: string
  NEXT_PUBLIC_SUPABASE_ANON_KEY: string
  NEXT_PUBLIC_SITE_URL?: string
  NEXT_PUBLIC_APP_URL?: string
}

/**
 * Read every public variable by its full, literal name.
 *
 * Next.js replaces `process.env.NEXT_PUBLIC_X` with its value when it builds
 * the browser bundle, but only when the name is written out. A lookup by a
 * computed name (`process.env[name]`) is left alone and is always undefined
 * in the browser, which made this file report the Supabase variables as
 * missing on every page load even though they were set.
 */
function readPublicEnv(): Record<keyof EnvConfig, string | undefined> {
  return {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  }
}

const REQUIRED_VARS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const

/**
 * Validates and returns environment variables.
 * On the server a missing required variable throws. In the browser it is
 * logged once and empty values are returned, so the page can still render.
 */
export function validateEnv(): EnvConfig {
  const env = readPublicEnv()
  const missingVars = REQUIRED_VARS.filter((name) => !env[name])

  if (missingVars.length > 0) {
    if (typeof window === "undefined") {
      throw new Error(
        `Missing required environment variables: ${missingVars.join(", ")}\n` +
          "Set them in .env.local (development) or the hosting project's settings (production)."
      )
    }
    console.error(
      `Missing environment variables: ${missingVars.join(", ")}. ` +
        "They are read when the site is built, so set them and rebuild."
    )
  }

  return {
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL || "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
    NEXT_PUBLIC_SITE_URL: env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL,
  }
}

/**
 * Gets the validated environment configuration
 * Safe to call multiple times - validation only runs once
 */
let cachedEnv: EnvConfig | null = null

export function getEnv(): EnvConfig {
  if (!cachedEnv) {
    cachedEnv = validateEnv()
  }
  return cachedEnv
}

/**
 * Get site URL with validation
 * Falls back to window.location.origin in browser if not set
 */
export function getSiteUrl(): string {
  const env = getEnv()

  if (env.NEXT_PUBLIC_SITE_URL) {
    return env.NEXT_PUBLIC_SITE_URL
  }

  if (env.NEXT_PUBLIC_APP_URL) {
    return env.NEXT_PUBLIC_APP_URL
  }

  if (typeof window !== "undefined") {
    return window.location.origin
  }

  throw new Error(
    "NEXT_PUBLIC_SITE_URL or NEXT_PUBLIC_APP_URL must be set in environment variables for server-side operations"
  )
}
