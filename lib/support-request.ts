import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * The contact form in settings → help (story 37).
 *
 * A request is saved as a row in support_tickets, which the admin "tickets"
 * page reads. RLS lets a signed-in person insert a ticket with their own
 * user_id and read their own tickets back; status and priority stay staff
 * fields. There is no "payment problem" subject while nothing is paid.
 */

export const SUPPORT_SUBJECTS = [
  { value: "general-inquiry", label: "general inquiry" },
  { value: "account-issue", label: "account issue" },
  { value: "feature-request", label: "feature request" },
  { value: "bug-report", label: "bug report" },
] as const

export type SupportSubject = (typeof SUPPORT_SUBJECTS)[number]["value"]

const MIN_LENGTH = 10

const labelFor = (value: string) => SUPPORT_SUBJECTS.find((s) => s.value === value)?.label

/** What is wrong with the form, in one line, or null when it can be sent. */
export function checkSupportRequest(subject: string, message: string): string | null {
  if (!labelFor(subject)) return "pick a subject."
  const text = message.trim()
  if (!text) return "write a message."
  if (text.length < MIN_LENGTH) return `say a bit more, at least ${MIN_LENGTH} characters.`
  return null
}

export type SupportResult = { ok: true; email: string | null } | { ok: false; error: string }

/** Save the request. Only a saved request gets a confirmation. */
export async function sendSupportRequest(
  supabase: SupabaseClient,
  subject: string,
  message: string,
): Promise<SupportResult> {
  const problem = checkSupportRequest(subject, message)
  if (problem) return { ok: false, error: problem }

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "sign in to send a message." }

  const email = user.email ?? null
  const { error } = await supabase.from("support_tickets").insert({
    user_id: user.id,
    email,
    subject: labelFor(subject),
    message: message.trim(),
  })
  if (error) return { ok: false, error: "that didn’t send. try again in a minute." }
  return { ok: true, email }
}
