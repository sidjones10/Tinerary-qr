/** Addresses that are typed by scripts, not people. See lib/server/email-guard.ts. */

/**
 * Gmail ignores dots, so scripts scatter them to pass one inbox off as many:
 * "j.a.n.e.d.oe@gmail.com". Four or more, or two in a row (which Gmail never
 * allows), is a script. "mary.jane.w.smith@gmail.com" has three and is fine.
 */
export function hasScatteredDots(email: string): boolean {
  const [name, domain] = email.toLowerCase().split("@")
  if (domain !== "gmail.com" && domain !== "googlemail.com") return false
  const base = name.split("+")[0]
  return base.includes("..") || base.split(".").length - 1 >= 4
}

/** Phone companies' email-to-text addresses: a sign-in link sent there is a text to a stranger. */
const TEXT_GATEWAYS = new Set([
  "txt.att.net",
  "mms.att.net",
  "vtext.com",
  "vzwpix.com",
  "tmomail.net",
  "messaging.sprintpcs.com",
  "pm.sprint.com",
  "email.uscc.net",
  "mms.uscc.net",
  "sms.myboostmobile.com",
  "sms.cricketwireless.net",
  "mms.cricketwireless.net",
  "msg.fi.google.com",
])

export function isTextGateway(email: string): boolean {
  return TEXT_GATEWAYS.has(email.toLowerCase().split("@")[1] ?? "")
}
