# story 104: terms and privacy change list

Draft for Sid's reviewer. **Nothing here is live.** The new words are in `lib/legal/terms.ts` and `lib/legal/privacy.ts`; a readable copy is in `docs/legal/draft-terms-and-privacy.md`. The pages only change when the pull request is merged, and it is not merged until Sid says yes.

Checked against the code on `main` at cfc793c (story 103), the Vercel project's settings and the Supabase project's settings on 14 Dec 2026.

## 1. decisions the reviewer needs to make

| # | question | draft today | why it matters |
| --- | --- | --- | --- |
| 1 | Effective date and notice | 3 february 2027, with the "what changed" email sent by 4 Jan (Sid, 1 Jan 2027) | The 9 Feb 2026 terms (§18) and privacy page (§14) promised **at least 30 days' notice by email** of material changes. Publishing sooner may break that promise. |
| 2 | Is Tinerary LLC a formed Texas LLC? | no, not formed (Sid, 23 Dec). The pages now say an individual runs tinerary | If it isn't formed yet, the operator line and every "Tinerary LLC" must change. |
| 3 | Contact address | support@tinerary.com (the footer's address) | The old pages used legal@tinerary.app. Nothing in the code shows that mailbox exists. Whichever is used must be read. |
| 4 | Age | 18+, or older where local law says so (Sid, 24 Dec 2026; the first draft said 13+) | The old per-country table (EEA 16, Korea 14, Brazil 18) is gone. The Texas SCOPE Act (HB 18) question from story 94 is still open: tinerary has no age field on the quick sign-ups. A lawyer should decide this. |
| 5 | Date of birth | described as it is: asked only on the email-and-password form, used only for the 18+ check | Recommend **stop collecting it** (story 94 follow-up): it has no other use now that payments, bookings and location tracking are gone. Then the privacy line comes out. |
| 6 | Disputes | Texas law, AAA arbitration in San Antonio (as before), now says **individual** arbitration and allows small claims court; EU/UK/Swiss consumer carve-out kept; Brazil and Australia paragraphs removed | "Individual" and the small-claims carve-out are new. Reviewer to confirm. |
| 7 | Liability cap | US$100 (was "greater of fees paid or $100"; there are no fees) | |
| 8 | Licence to your content | narrowed to running tinerary, showing plans to the people §5–6 name, stolen copies, and showing public plans on discover and the homepage | The old licence was "transferable, sublicensable… promoting the Service". The homepage "featured" setting (story 98) puts public plans on the homepage, so that use is named. |
| 9 | Retention periods | a marked gap in privacy §9 | Nothing in the code deletes these on a schedule: sign-in records with IP address (`login_events`), error records (`error_logs`), email send records (`email_logs`), discover counts (`discover_events`), support tickets, backups. The old page promised "usage data 24 months, support 3 years" and nothing enforced it. Suggested: sign-in IPs 90 days, error and email records 12 months, discover counts 12 months, support tickets 2 years after close. Each needs a scheduled job before the page promises it. |
| 10 | Data requests | answered by email within 30 days | There is no self-serve "download my data". |

## 2. things the draft says that the product must match first

These are true gaps I found. The draft describes the product honestly as it is, except where noted, so each one is either a fix before publishing or a decision to live with.

1. **Anyone with a plan's share link sees the whole plan**, not just "the addresses, notes and who's in". `trip_extras` (migration 132) gives everyone on the plan (owner, cohosts, share-link holders, people who answered through it) photos, the packing list, expenses and comments. The draft says so. Story 103's add-people line ("anyone with this link sees the addresses, notes and who's in") understates it. Sid to choose: keep the access and fix that line, or narrow what link holders see before they answer.
2. **Photo files survive account deletion.** Found in story 36: deleting an account deletes the rows, but uploaded files stay in Supabase storage. Deleting a plan does remove its files (`delete_trip`). The draft says deleting an account deletes "your profile, your plans, your answers and your comments" and deliberately does not mention photos. Fix the storage clean-up, then add "and photos".
3. **Guests are not asked for an email.** The story text says guests give "optionally an email for one reminder". That doesn't exist: guests give a first name only and get no reminders (story 43 notes). The draft says guests get no emails. A guest reminder would be its own story.
4. **The "sign-in alerts" switch does nothing.** Settings > notifications shows it, but `/api/auth/signin` always sends the alert. The draft says the alert can't be turned off. Remove the switch or make it work.
5. **Push notifications and SMS are switches with nothing behind them.** No VAPID keys or Twilio keys are set in Vercel, so no push or text is ever sent, but settings shows "push notifications", "sms notifications" and "phone verification". The draft mentions neither. Hide those switches (separate story) or set them up and add them to the privacy page.
6. **Sentry may be receiving server logs.** Vercel has the Sentry integration's variables, including `SENTRY_VERCEL_LOG_DRAIN_URL`. If that log drain is on, request logs (including IP addresses) go to Sentry, and Sentry belongs in the privacy page's company table. The code has no Sentry library. Sid to check Vercel > Settings > Log Drains.
7. **Upstash region** is unknown from here; the table says "[region to confirm]". Upstash holds per-IP request counts for rate limiting.
8. **An old create page still asks for location.** `/create-wizard` (linked only from the admin pages list) has "use current location" (one-off browser location) and sends what you type to OpenStreetMap's Nominatim. The normal flow (`/start`) uses neither. The draft says tinerary doesn't collect your location. Recommend deleting `/create-wizard`; until then, an admin-only page is the only exception.
9. **Paid placement code in discover ranking.** `lib/discovery-algorithm.ts` boosts plans from business accounts with a paid tier. Nobody pays today, so it does nothing, but if it ever turns on, "shows no ads" becomes false unless boosted plans are labelled.
10. **Marketing emails still need a postal address** (CAN-SPAM), already on Sid's list. Marketing sends stay paused; the draft only promises unsubscribe.
11. **Place search (story 97)** is on hold. When it ships, the provider goes in privacy §7 before it goes live; the draft already says so.

## 3. taken out (story 104 list)

| old text | where | done |
| --- | --- | --- |
| Paid tiers, business plans $49–$399/month, billing, cancellation | terms §8 | removed; terms open with "tinerary is free…" |
| Bookings, Stripe payments, 5–15% commissions, refunds | terms §7, §3 | removed; §3 says tinerary sells nothing and takes no bookings |
| AI recommendations, partner promotions | terms §3, §10; privacy §4 | removed |
| Precise GPS location and location tracking | terms §2; privacy §2, §9, §12 | removed; privacy says we don't collect device location |
| Stripe and partner businesses as sources or recipients | privacy §2.3, §5.2 | removed |
| Google Analytics, marketing cookies, consent banner | privacy §5.2, §8 | removed. **What runs:** no analytics script at all (`@vercel/analytics` is installed but never mounted), no third-party cookies; only sign-in cookies and device storage, listed in privacy §8 |
| Minor accounts, parental consent for payments and location, "personalization controls" | terms §2; privacy §9, §12 | removed (they only existed for removed features) |
| Transaction records kept 7 years | privacy §7 | removed (there are no transactions) |
| Phone and email verification, "messages sent to other users" | privacy §2.1, §11 | removed (no phone sign-up, no user-to-user messages page in the product) |

## 4. put in

| what | where | checked against |
| --- | --- | --- |
| Guests: first name only; anyone with the link sees it | terms §5; privacy §2, §4 | `lib/guest-identity.ts`, `use-trip-rsvp.ts` |
| Links: anyone with the share link sees the whole plan | terms §5; privacy §4 | migration 132 `plan_role` / `trip_extras` |
| Public plans: area only on discover and to search engines; owner switches for exact addresses, notes, photos | terms §5; privacy §4 | migrations 123, 127, 130; `lib/stop-address.ts` |
| New plans start public; private plan; private account | terms §5; privacy §4 | story 62 |
| Stealing: who can, the private-plan switch, what is and isn't copied | terms §6; privacy §5 | migration 135, `lib/who-sees.ts` |
| Accounts with no password, sign-in by emailed link, optional password, shared-device option | terms §4 | stories 94, 102; `lib/shared-device.ts` |
| Date of birth: who is asked and why | privacy §2 | `components/email-auth-form.tsx` (see decision 5) |
| Companies: Supabase (us-east-1), Vercel, Resend, Upstash | privacy §7 | Supabase project settings, Vercel env vars |
| Every email, when it's sent, how to stop it | privacy §6 | `lib/email/subjects.ts`; a unit test fails if a new email type has no row |
| Deleting a plan (immediate, files removed, "cancelled" alert) and an account (30 days, "keep my account", 7-day warning) | privacy §9 | `delete_trip` (migration 107), story 36 |
| Sign-in records (IP, browser), rate limiting, error records, discover counts | privacy §2 | `login_events`, `lib/rate-limit.ts`, `lib/server/log-fault.ts`, migration 128/134 |
| "tinerary is free…" line, new effective date, 30-day "what changed" note | top of both pages | `components/legal-page.tsx` |

## 5. price and plan wording in the code ("$49", "$149", "$399", "commission", "subscription", "premium", "enterprise")

714 matching lines in 51 files (full list: `docs/legal/story-104-price-hits.txt`). Sorted by who can see them:

**Anyone could see these before this PR (fixed here):**
- Settings > "business" tab: shown to every signed-in person with a lock icon, and clicking it opened `components/business-settings.tsx` with "$49/mo" and "$49–$399/mo". Now the tab and the section only exist while phase 2 is on.
- `/promotion/[id]`: not behind the phase 2 gate; any address under it showed a made-up "$89 Santorini sunset tour" with a booking panel. Now behind the phase 2 gate.
- `/pricing` in the sitemap (non-admins get redirected). Removed from the sitemap.
- The terms page itself (§7, §8).

**Admins only (phase 2 routes and admin pages):** `/pricing`, `/business*`, `/creator*`, `/creators`, `/deals`, `/transactions`, `/affiliate`, `/mentions`, `/admin/*`, and the components and actions they use (`business-profile-content`, `business-analytics-content`, `deals/manage`, `transactions-content`, `mentions-content`, `affiliate-content`, `enterprise-*`, `paywall-gate`, `payment-settings`, `performance-report-settings`, `webhook-management`, `business-actions`, `promotion-actions`, `booking-actions`).

**Only for business accounts (none exist for ordinary people):** "Premium"/"Enterprise" badge in `help-support-settings.tsx`; enterprise branding in `profile-settings.tsx` (with `enterprise-branded-profile.tsx`, which has a price).

**Email templates:** `lib/email-notifications.ts` lines 599–600, the plan upgrade/downgrade emails ("Basic $49, Premium $149, Enterprise $399"). Switched off by `BILLING_EMAILS_ENABLED = false` (story 46). No marketing, invite, reminder or account email contains any of the words. Supabase Auth's own templates (sign-up confirmation) are in the Supabase dashboard and were not checked from here.

**Code with no visible text:** `lib/tiers.ts`, `lib/paywall.ts`, `lib/commission.ts`, `lib/subscription-lifecycle.ts`, `lib/business-tier-service.ts`, `lib/enterprise.ts`, `lib/business-plan.ts`, `lib/creator-service.ts`, `lib/database.types.ts`, `lib/discovery-algorithm.ts` (see §2 item 9), `app/api/enterprise/*`, `app/api/business/reports`.

**Not about money:** web push "subscription" (`app/api/push/*`, `lib/push-notifications.ts`, admin notifications health), the messages page's realtime "subscription", "premium locations" in the fake promotion text.

## 6. also in the pull request

- Settings links to /terms and /privacy (sign-up already did, in all three sign-up forms).
- Every sign-up records terms version 2.0.0 (one constant; it was "1.0.0" in two places).
- Tests: `__tests__/legal-pages.test.ts` (12) and `e2e/legal-pages.spec.ts` (375px and desktop, signed in and out, largest text).

## 7. draft email to existing accounts (not sent)

Send only after the reviewer's yes, through the admin bulk email flow (preview, test to self, dry run, typed count). It's a service notice, not marketing, so it goes to every account that agreed to the old terms. Accounts made since the new pages went live (terms version 2.0.0) and our own test accounts are skipped.

> **subject:** we rewrote our terms and privacy page
>
> **preheader:** they now describe tinerary as it is. nothing to buy, nothing to do.
>
> hi [first name],
>
> we rewrote tinerary's terms and privacy page so they describe what tinerary really does. the new versions take effect on 3 february 2027.
>
> - tinerary is free. there is nothing to buy on it today. if that changes, we will tell you first.
> - we took out paid plans, bookings, payments and location tracking. tinerary has none of them.
> - we now say plainly who sees what: anyone with a plan's link sees the whole plan, and public plans show the area only.
> - disputes in the united states of america still go to arbitration in san antonio. the new terms say each person's claim is handled on its own, and that either side can use small claims court instead.
> - we list every email we send and how to stop each one, and how deleting a plan or your account works.
>
> you don't need to do anything. if you keep using tinerary after 3 february, the new terms apply. if you'd rather not, you can delete your account in settings.
>
> [read the terms] [read the privacy page]
>
> questions? write to support@tinerary.com.
