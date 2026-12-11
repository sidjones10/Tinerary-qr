import type { SupabaseClient } from "@supabase/supabase-js"
import { APP_URL, sendPasswordResetEmail } from "@/lib/email-notifications"

/**
 * Story 45: every password reset goes out as our own email.
 *
 * generateLink makes a one-time recovery token without sending anything; the
 * link opens /auth/confirm?type=recovery, which signs the person in for the
 * reset and lands on /auth/reset-password. The token lasts as long as the
 * project's email OTP expiry in Supabase auth settings (1 hour by default),
 * which is what the email promises.
 *
 * An address with no account gets nothing and the caller can't tell, so the
 * reset form never reveals who has an account.
 */
export async function sendPasswordReset(admin: SupabaseClient, email: string): Promise<{ sent: boolean }> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email })
  const tokenHash = data?.properties?.hashed_token
  if (error || !tokenHash) return { sent: false }
  const url = `${APP_URL}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`
  const result = await sendPasswordResetEmail(email, url)
  return { sent: result.success }
}
