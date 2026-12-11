/**
 * Which deployment this code is running in, for diagnostics.
 *
 * Vercel sets VERCEL_ENV at runtime ("production", "preview" or
 * "development"). NODE_ENV is inlined at build time and can't tell a preview
 * from the live site, so it is only the fallback. Never "unknown" (story 48).
 */
export type DeployEnvironment = "production" | "preview" | "development"

export function deployEnvironment(
  env: Record<string, string | undefined> = process.env,
): DeployEnvironment {
  const vercel = env.VERCEL_ENV
  if (vercel === "production" || vercel === "preview" || vercel === "development") return vercel
  return env.NODE_ENV === "production" ? "production" : "development"
}
