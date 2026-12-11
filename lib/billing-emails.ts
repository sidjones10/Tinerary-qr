/**
 * Story 46: billing emails cannot send.
 *
 * Paid plans do not exist yet, so the plan-change emails ("downgrade
 * scheduled" and "you've been upgraded!") are switched off everywhere. The
 * templates stay in lib/email-notifications.ts for when billing is real.
 * Turn this on only together with real payments (see PAYWALL_ENABLED in
 * lib/paywall.ts and PHASE_2_ENABLED in lib/phase2.ts).
 */
export const BILLING_EMAILS_ENABLED = false
