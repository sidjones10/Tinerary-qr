/**
 * The date is 30 days after the "what changed" email, which goes out by
 * 28 Dec 2026: the 9 Feb 2026 terms (§18) and privacy page (§14) promised
 * 30 days' notice of material changes. If the email goes out later than
 * that, move this date by the same number of days.
 */
/** 2.1.0 raised the minimum age from 13 to 18 (24 Dec 2026), before 2.0.0 took effect. 2.2.0 says how suggested stops are ordered. */
export const LEGAL_VERSION = "2.2.0"
export const LEGAL_EFFECTIVE = "27 january 2027"
export const LEGAL_EFFECTIVE_ISO = "2027-01-27"

/** Where legal and privacy questions go. The site footer already uses this address. */
export const LEGAL_CONTACT = "support@tinerary.com"
