import { LEGAL_CONTACT, LEGAL_EFFECTIVE, LEGAL_EFFECTIVE_ISO, LEGAL_VERSION } from "./meta"
import type { LegalDoc } from "./types"

const mail = `[${LEGAL_CONTACT}](mailto:${LEGAL_CONTACT})`
const notifications = "[settings, notifications](/settings?section=notifications)"

/**
 * Story 104 draft of the privacy page, written from what the code and the
 * production setup do in December 2026. Not live until Sid's reviewer says yes.
 */
export const PRIVACY: LegalDoc = {
  title: "privacy policy",
  version: LEGAL_VERSION,
  effective: LEGAL_EFFECTIVE,
  effectiveIso: LEGAL_EFFECTIVE_ISO,
  topLine: "we collect what it takes to plan things together, and nothing to sell. we don’t sell your information, we don’t show ads, and we don’t track where you are.",
  changed: [
    "we took out location tracking, payments, google analytics, marketing cookies and partner businesses. tinerary uses none of them.",
    "we now say exactly who can see what: people with a plan’s link, guests, and people who find a public plan on discover.",
    "we now name the companies that handle your data, list every kind of email we send and how to stop it, and say how deleting a plan or an account works.",
    "we now say how we choose the stops we suggest while you make a plan, and how to turn off the part that is about you.",
  ],
  sections: [
    {
      id: "who-we-are",
      title: "1. who we are",
      blocks: [
        {
          p: "Tinerary is run by an individual in San Antonio, Texas, and is not a registered company yet. That person (“we”, “us”) is responsible for the information described here. Questions go to " +
            mail +
            ". These words go with our [terms](/terms).",
        },
      ],
    },
    {
      id: "what-we-collect",
      title: "2. what we collect",
      blocks: [
        { h: "when you make an account" },
        {
          list: [
            "Your email address. That is all an account needs.",
            "A password, only if you choose to set one. We store it scrambled (hashed) and can’t read it.",
            "Your date of birth, if you join through the email-and-password form or by saving or stealing a plan. We use it only to check that you are 18 or older. If you join while making your own plan, we don’t ask for it; we ask you to confirm you’re 18 or older.",
            "Which version of these pages you agreed to, and when, and whether you said yes to marketing emails (it starts off).",
          ],
        },
        { h: "what you choose to add" },
        {
          list: [
            "Your profile, if you fill it in: name, username, photo, bio, a town or area, a website and a phone number. Your phone number is never shown to other people.",
            "Your plans and everything on them: titles, dates, stops, places and street addresses, notes, photos, packing lists, expenses, comments and answers.",
            "Plans you save, steal, like or follow, and people you follow.",
            "Messages you send us through the contact form in settings.",
          ],
        },
        { h: "guests (answering without an account)" },
        {
          p: "A guest gives a first name and an answer (“i’m in”, “maybe” or “can’t”). The browser keeps a random code so the guest can change the answer later from the same device; we store that code with the answer. Guests are not asked for an email address and get no emails from us.",
        },
        { h: "people you add by email" },
        {
          p: "If you ask tinerary to email a plan to someone, we use the address you type to send that one email, and we keep a record that it was sent. The person doesn’t get an account unless they make one.",
        },
        { h: "sign-in and safety records" },
        {
          list: [
            "When you sign in with a password, we record the time, your IP address and your browser, so we can send a sign-in alert and let you sign out everywhere.",
            "To stop abuse, we count requests from each IP address for a few minutes at a time.",
            "When something breaks on our side, we record which page, what went wrong, and your account (if you are signed in). We don’t record your email address or what was on your plan.",
          ],
        },
        { h: "how tinerary is used" },
        {
          p: "We count which plans are opened, saved and stolen from discover, and which way of browsing discover people use. These counts are tied to your account, or to a random code on your device if you are signed out. We use them to make discover better. We don’t use any outside analytics or advertising service.",
        },
        {
          p: "While you make a plan, we suggest stops from other people’s public plans. To choose which come first, we look at what is popular, and at the plans you make, open, save and steal and what you search for on tinerary. To turn off the part that is about you, use [settings, privacy](/settings?section=privacy).",
        },
        { h: "what we don’t collect" },
        {
          p: "We don’t collect your location from your device, your contacts, payment card details, or advertising identifiers. Places on a plan are only the ones you type.",
        },
      ],
    },
    {
      id: "how-we-use-it",
      title: "3. how we use it",
      blocks: [
        {
          list: [
            "To run tinerary: show your plans to the people you choose, save answers, make stolen copies, and send the emails listed in section 6.",
            "To keep accounts safe: sign-in links, sign-in alerts, and stopping spam and abuse.",
            "To fix problems and decide what to build next, from the records and counts in section 2.",
            "To send marketing emails, only if you said yes to them.",
            "To follow the law and answer lawful requests.",
          ],
        },
        {
          p: "We use your information because you asked us to run tinerary for you, because keeping it safe and working is in our and your legitimate interest, because you agreed (marketing emails), or because the law requires it. We don’t use your information to make automated decisions that have legal or similarly serious effects on you.",
        },
      ],
    },
    {
      id: "who-sees-what",
      title: "4. who sees what on tinerary",
      blocks: [
        {
          table: {
            head: ["who", "what they see"],
            rows: [
              [
                "the plan’s owner and cohosts",
                "everything on the plan, including expenses and everyone’s answers.",
              ],
              [
                "anyone with the plan\u2019s link, including people who answered through it",
                "the whole plan: street addresses, notes, photos, the packing list, expenses, comments, and the names of the people who answered.",
              ],
              [
                "people who find a public plan on discover, on someone’s profile or through a search engine",
                "the title, dates, stops and times, and the area of each place (not the street address). Not notes, guest names, the packing list, expenses or comments, unless the owner switched on “show exact addresses”, “show notes to everyone” or “show photos to everyone”.",
              ],
              [
                "people looking at your profile",
                "your name, username, photo, bio and public plans. If you make your account private, your profile lists nothing to others.",
              ],
            ],
          },
        },
        {
          p: "New plans start public. You can make a plan private (only people with its link) or make your whole account private in settings. A private plan is still open to anyone with its link.",
        },
      ],
    },
    {
      id: "stealing",
      title: "5. stealing a plan",
      blocks: [
        {
          p: "Anyone who can see a plan can make their own copy of it (“steal this trip”). The copy keeps the title, dates, and the stops with their times and order, with only the area of each place. It doesn’t copy street addresses, notes, photos, guest names, answers, packing lists or expenses. On a private plan, the owner can switch off “let people with the link steal this”. A copy belongs to the person who made it and doesn’t change or disappear when the original does.",
        },
      ],
    },
    {
      id: "emails",
      title: "6. emails we send, and how to stop each kind",
      blocks: [
        {
          table: {
            head: ["email", "when it’s sent", "how to stop it"],
            rows: [
              [
                "sign-in link, and “confirm it’s you to save”",
                "only when you ask to sign in, or save or steal a plan with an email that already has an account",
                "it only comes when you ask for it",
              ],
              [
                "confirm your email",
                "once, when you sign up with a password",
                "sent once",
              ],
              ["welcome", "once, after you make an account", "sent once"],
              ["password reset", "only when you ask for one", "it only comes when you ask for it"],
              [
                "sign-in alert",
                "each time someone signs in to your account with your password",
                "it can’t be turned off, because it protects your account",
              ],
              [
                "an invitation to a plan",
                "when someone on tinerary types your address to send you their plan",
                "ask that person not to send more. Each one is sent by a person, one at a time",
              ],
              [
                "“[name] made you a co-host”",
                "when a plan’s owner types your address to let you edit its stops",
                "ask that person not to send more. Each one is sent by a person, one at a time",
              ],
              [
                "the day-before reminder",
                "at 9am the day before a plan starts, to the owner and to account holders who answered “i’m in” or “maybe”",
                "turn off “email notifications” in " + notifications,
              ],
              [
                "“[name] cancelled [plan]”",
                "when the owner deletes a plan you answered, before it has happened",
                "turn off email notifications, or “trip and event changes”, in " + notifications,
              ],
              [
                "daily digest",
                "one email an evening per plan you own, with new answers and comments; nothing on quiet days",
                "the “daily digest” switch in " + notifications,
              ],
              [
                "replies to your comments",
                "when someone replies to your comment, at most one an hour per conversation",
                "the “replies to your comments” switch in " + notifications,
              ],
              [
                "changes to our terms or privacy page",
                "to every account, only when one of these pages changes in a way that matters",
                "it can\u2019t be turned off, because it tells you about changes to your agreement with us",
              ],
              [
                "account deletion warning",
                "7 days before an account you asked to delete is deleted",
                "press “keep my account”, or let the deletion finish",
              ],
              [
                "“one question.”",
                "once, to ask whether you want marketing emails, if you never told us",
                "sent once. press “no thanks”, or use its unsubscribe link",
              ],
              [
                "news from tinerary (marketing)",
                "only if you said yes; off unless you turn it on",
                "the unsubscribe link in every one, or the “marketing & promotions” choice in " + notifications,
              ],
            ],
          },
        },
        {
          p: "If an email to you bounces hard or is marked as spam, we stop sending to that address.",
        },
      ],
    },
    {
      id: "services",
      title: "7. companies that handle your data for us",
      blocks: [
        {
          p: "We don’t sell your information or share it for advertising. These companies handle it only to run tinerary for us:",
        },
        {
          table: {
            head: ["company", "what it does", "where"],
            rows: [
              ["Supabase", "our database, sign-in, and photo storage", "United States of America (us-east-1)"],
              ["Vercel", "hosts the website; sees each request, including your IP address", "United States of America and its global network"],
              ["Resend", "sends our emails", "United States of America"],
              ["Upstash", "counts requests per IP address for a few minutes, to stop abuse", "the counts are deleted after a few minutes"],
            ],
          },
        },
        {
          p: "If we add a service that searches for places as you type, it will see what you type into the place box, and we will add it here before it goes live. We may also share information when the law requires it, to protect someone’s safety, or if tinerary changes hands (we would tell you first).",
        },
      ],
    },
    {
      id: "device-storage",
      title: "8. cookies and what we keep on your device",
      blocks: [
        {
          p: "Tinerary uses only what it needs to work. There are no advertising or analytics cookies, so there is no cookie banner. What we keep on your device:",
        },
        {
          list: [
            "sign-in cookies, so you stay signed in (they end when the browser closes if you chose “this is a shared device”);",
            "the shared-device choice itself;",
            "for guests: a random code and the first name you typed, so you can change your answer;",
            "plans you started but haven’t confirmed yet, for up to 7 days;",
            "small settings, like your theme, language, and which way you browse discover.",
          ],
        },
      ],
    },
    {
      id: "deleting",
      title: "9. how long we keep things, and deleting",
      blocks: [
        {
          p: "**Deleting a plan.** Only the owner can delete a plan. It is deleted straight away, with its stops, notes, answers, comments, photos and cover. If the plan hasn’t happened yet, the people who answered get a “cancelled” alert. Copies other people already stole are theirs and stay.",
        },
        {
          p: "**Deleting your account.** In [settings, account](/settings?section=account), choose to delete your account. It is deleted 30 days later. Until then you can change your mind by pressing “keep my account”, and we email you 7 days before. When it is deleted, your profile, your plans, your answers and your comments are deleted with it.",
        },
        {
          p: "**Everything else.** We keep your account information until you delete your account. Sign-in records, error records, records of emails we sent, and discover counts are kept until we delete them; we are setting a time limit for each and will list them here when they are in place.",
        },
      ],
    },
    {
      id: "your-rights",
      title: "10. your choices and rights",
      blocks: [
        {
          list: [
            "See and change your profile and plans at any time in tinerary.",
            "Ask for a copy of the information we hold about you, or ask us to correct or delete it, at " + mail + ". We answer within 30 days.",
            "Delete your account yourself in settings.",
            "Turn emails off as section 6 describes.",
            "Make a plan or your whole account private.",
          ],
        },
        {
          p: "Depending on where you live (for example California, Texas, other states in the United States of America, the European Union or the United Kingdom), you may have more rights, such as to object to or limit how we use your information, to move it to another service, to appeal a decision we make about your request, or to complain to your data protection authority. Write to us to use any of them; we won’t treat you differently for doing so. We don’t sell or “share” personal information as those laws define it.",
        },
      ],
    },
    {
      id: "children",
      title: "11. children",
      blocks: [
        {
          p: "Tinerary is for people 18 and older. We don’t knowingly collect information from anyone under 18. If you think someone under 18 has given us information, write to " +
            mail +
            " and we will delete it.",
        },
      ],
    },
    {
      id: "security",
      title: "12. keeping it safe",
      blocks: [
        {
          p: "Information travels encrypted between your device and tinerary, and our database only lets each person read what this page says they can see. Only a small number of admins can see account details, and email addresses are masked for them unless they have a reason to reveal one, which is logged. No system is perfectly secure; if something goes wrong that affects you, we will tell you as the law requires.",
        },
      ],
    },
    {
      id: "transfers",
      title: "13. where your information is kept",
      blocks: [
        {
          p: "Tinerary is run from the United States of America and your information is stored there. If you use tinerary from somewhere else, your information is moved to the United States of America, where the laws may differ from yours.",
        },
      ],
    },
    {
      id: "changes",
      title: "14. changes to this page",
      blocks: [
        {
          p: "When we change this page in a way that matters, we will email account holders and show a “what changed” note at the top before the change takes effect, and give at least 30 days’ notice for a change that uses your information in a new way.",
        },
      ],
    },
    {
      id: "contact",
      title: "15. contact",
      blocks: [
        {
          p: "Tinerary, San Antonio, Texas. Email " +
            mail +
            ", and put “privacy request” in the subject line for anything in section 10.",
        },
      ],
    },
  ],
}
