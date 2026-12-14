/**
 * Story 106: the Android app on Google Play is a Trusted Web Activity that
 * opens www.tinerary.com full screen. Android only trusts it (no browser bar,
 * and tinerary links open in it) when /.well-known/assetlinks.json on that
 * host names this package and the SHA-256 of the key that signed the install.
 *
 * Two keys sign the app, and both go in the list:
 *   - the upload key, which signs the .aab Sid uploads (see docs/android.md);
 *   - Play's app signing key, which signs what people install. Play Console
 *     shows it under "app integrity" after the first upload.
 * A fingerprint is public, not a secret. ANDROID_CERT_SHA256 (comma separated)
 * adds more without a code change.
 */

export const ANDROID_PACKAGE = "com.tinerary.app"

/**
 * The host the app opens. tinerary.com (no www) redirects here in Vercel, and
 * Android will not follow a redirect when it checks assetlinks.json, so links
 * typed without www open in the browser, not the app.
 */
export const APP_HOST = "www.tinerary.com"

/** Fill in once the keys exist: "AB:CD:…" (32 pairs, uppercase). */
export const ANDROID_CERT_FINGERPRINTS: string[] = []

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/

export function assetLinks(extra: string | undefined = process.env.ANDROID_CERT_SHA256) {
  const fromEnv = (extra ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => FINGERPRINT.test(s))
  const fingerprints = [...new Set([...ANDROID_CERT_FINGERPRINTS, ...fromEnv])]
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]
}

export const OFFLINE_LINE = "you're offline. your plans will be here when you're back."

/**
 * The public page Google Play links to for account deletion. Every line has
 * to stay true to what lib/account-deletion.ts and migration 116 do.
 */
export const DELETE_PAGE = {
  title: "delete your tinerary account",
  intro: "tinerary is made by tinerary llc. this is how to delete your account and what happens to your data.",
  steps: [
    "sign in on the tinerary app or at www.tinerary.com.",
    "open settings, then account.",
    'press "delete my account", type your username to confirm, and press "delete my account" again.',
  ],
  noAccess: "can't sign in? email support@tinerary.com from the address on your account and we'll delete it for you.",
  deleted: [
    "your account, profile and sign-in details",
    "your trips and events, and the stops in them",
    "your photos, comments and answers",
    "your follows, saves and alerts",
  ],
  kept: [
    "messages you sent us through help, so we can answer them",
    "a record of emails we sent you, and if you unsubscribed, your email address on our do-not-email list",
  ],
  when: "your account is deleted for good 30 days after you ask. until then you can sign in and press \"keep my account\" to stop it. we email you 7 days before.",
}
