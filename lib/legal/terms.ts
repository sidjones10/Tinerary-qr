import { LEGAL_CONTACT, LEGAL_EFFECTIVE, LEGAL_EFFECTIVE_ISO, LEGAL_VERSION } from "./meta"
import type { LegalDoc } from "./types"

const mail = `[${LEGAL_CONTACT}](mailto:${LEGAL_CONTACT})`

/**
 * Story 104 draft of the terms. Describes the product as it is in December
 * 2026: free, no bookings, no payments, no subscriptions, no AI, no location
 * tracking. Not live until Sid's reviewer says yes.
 */
export const TERMS: LegalDoc = {
  title: "terms of service",
  version: LEGAL_VERSION,
  effective: LEGAL_EFFECTIVE,
  effectiveIso: LEGAL_EFFECTIVE_ISO,
  topLine: "tinerary is free. there is nothing to buy on it today. if that changes, we will tell you first.",
  changed: [
    "you must now be 18 or older to use tinerary. it was 13.",
    "we took out paid plans, bookings, payments, commissions and location tracking. tinerary has none of them.",
    "we added what tinerary really does: guests who answer with a first name, links that show addresses and notes, public plans that show the area only, and stealing a plan.",
    "we added accounts with no password, where you sign in with a link we email you.",
    "disputes in the united states of america still go to arbitration in san antonio. the new terms say each person’s claim is handled on its own, and that either side can use small claims court instead.",
    "the privacy page now names the companies that handle your data and every kind of email we send, with how to stop it.",
  ],
  sections: [
    {
      id: "agreement",
      title: "1. who we are, and agreeing to these terms",
      blocks: [
        {
          p: "Tinerary is run by an individual in San Antonio, Texas, and is not a registered company yet (“tinerary”, “we”, “us”). These terms cover the tinerary website and anything else we run under the tinerary name (together, “tinerary”).",
        },
        {
          p: "By using tinerary, or by continuing past a screen that links to these terms, you agree to them. If you don’t agree, please don’t use tinerary. Our [privacy page](/privacy) explains what we do with your information and is part of these terms.",
        },
      ],
    },
    {
      id: "who-can-use",
      title: "2. who can use tinerary",
      blocks: [
        {
          p: "You must be 18 or older to use tinerary, or older if the law where you live sets a higher age for using a service like this.",
        },
        {
          p: "Most ways of joining tinerary ask only for an email address and ask you to confirm you’re 18 or older. We don’t knowingly let anyone under 18 use tinerary. If we learn that someone under 18 has an account or has answered a plan, we delete what they gave us.",
        },
      ],
    },
    {
      id: "what-tinerary-is",
      title: "3. what tinerary is",
      blocks: [
        { p: "Tinerary is a free place to plan a trip (going somewhere) or an event (staying in town) with other people. You can:" },
        {
          list: [
            "make a plan with stops, times, places, notes, photos, a packing list and shared expenses;",
            "add people by sending them the plan’s link, or by having tinerary email it to them;",
            "let people answer “i’m in”, “maybe” or “can’t”, with or without an account;",
            "make a plan public, so it shows on discover and can be found by search engines;",
            "save plans you like, and “steal” a plan, which makes your own copy to change.",
          ],
        },
        {
          p: "Tinerary does not sell anything, take bookings, process payments or charge fees, and it shows no ads. Tinerary does not organize, run or check the trips and events people plan on it. Expenses on a plan are a shared note of who paid what; no money moves through tinerary.",
        },
        {
          p: "We may change, add or remove features. If we ever plan to charge for anything, we will tell you first, and nothing you use for free today will start costing money without your say.",
        },
      ],
    },
    {
      id: "accounts",
      title: "4. your account",
      blocks: [
        {
          p: "You can make an account with only an email address. That is a full account with no password: to sign in again, you ask for a link and we email it to you. You can add a password later in settings if you want one. You can also sign up with an email address and a password.",
        },
        {
          p: "Whoever can open your email can sign in to your tinerary account, so keep your email safe. On a shared or public device, choose “this is a shared device” when you sign in, so you are signed out when the browser closes. If you think someone else got in, press “that wasn’t me, sign out everywhere” in the sign-in alert email, or tell us at " +
            mail +
            ".",
        },
        {
          p: "You don’t need an account to answer a plan you were sent. A guest gives a first name and an answer; see section 5.",
        },
        {
          p: "One person per account. Don’t make accounts to pretend to be someone else or to get around a block. We may suspend or close an account that breaks these terms, and we will tell you why unless the law or someone’s safety stops us. You can delete your account at any time; the [privacy page](/privacy#deleting) explains how deletion works.",
        },
      ],
    },
    {
      id: "who-sees-what",
      title: "5. links, guests and public plans: who sees what",
      blocks: [
        {
          p: "**Anyone with a plan’s link can see the whole plan: its street addresses, notes, photos, packing list, expenses, comments, and the names of the people who answered.** Send a link only to people you’d tell in person. Anyone you send it to can pass it on.",
        },
        {
          p: "**Guests.** Someone who answers without an account gives a first name and an answer. Anyone with the plan’s link can see that name next to the answer. Guests are not asked for an email address.",
        },
        {
          p: "**Public plans.** A public plan shows on discover and can be found by search engines. There, people see the area of each stop (like the neighborhood or town), not the street address, and they don’t see notes, guest names, the packing list or expenses. The owner can choose to show exact addresses, notes or photos to everyone; those switches are off unless the owner turns them on. New plans start public; you can make any plan private, or make your whole account private, in the plan or in settings.",
        },
        {
          p: "**Private plans.** A private plan does not show on discover or to search engines. It is still open to anyone who has its link, as above.",
        },
        {
          p: "You decide what goes on a plan and who gets its link. Please don’t put anything on a plan that you wouldn’t want the people holding its link to see.",
        },
      ],
    },
    {
      id: "stealing",
      title: "6. stealing a plan",
      blocks: [
        {
          p: "Anyone who can see a plan can “steal” it: tinerary makes them their own copy to change. A public plan can always be stolen. On a private plan, the owner can switch off “let people with the link steal this”; it is on unless the owner turns it off.",
        },
        {
          p: "A copy keeps the plan’s title, dates, and the stops with their times and order. It keeps only the area of each place, not the street address. It does not copy notes, photos, guest names, answers, the packing list or expenses. A copy of a private plan does not keep its cover photo.",
        },
        {
          p: "A stolen copy belongs to the person who made it. If you change or delete your plan later, copies already made don’t change.",
        },
      ],
    },
    {
      id: "your-content",
      title: "7. what you put on tinerary",
      blocks: [
        {
          p: "What you write and upload (plans, notes, photos, comments, answers and your profile) stays yours. You give tinerary a non-exclusive, worldwide, free licence to store it, show it to the people sections 5 and 6 describe, make stolen copies as section 6 describes, and show public plans in tinerary’s own places, such as discover and the tinerary homepage. This licence is only for running tinerary. It ends when you delete the content or your account, except for copies other people already stole and for backups that are deleted on their normal schedule.",
        },
        {
          p: "Only post things you have the right to post. If you upload a photo of other people, make sure they’re fine with it.",
        },
      ],
    },
    {
      id: "rules",
      title: "8. rules",
      blocks: [
        { p: "Don’t use tinerary to:" },
        {
          list: [
            "post anything unlawful, threatening, harassing, hateful, sexually explicit, or that shares someone else’s private information without their permission;",
            "post anything that infringes someone else’s copyright, trademark or other rights;",
            "pretend to be another person or organization;",
            "send spam, or add people to plans who didn’t ask to be added;",
            "get into accounts or data that aren’t yours, or test, scan or break tinerary’s security;",
            "scrape or copy tinerary in bulk with bots, or put an unreasonable load on it;",
            "spread malware, or do anything else that breaks the law.",
          ],
        },
      ],
    },
    {
      id: "reports",
      title: "9. reports and removal",
      blocks: [
        {
          p: "You can report a plan or a photo from discover. A reported cover photo is hidden while we look at it. We may hide or remove content, take a plan off discover, or close an account that breaks these terms or the law. If we remove something of yours, you can ask us why and ask us to look again at " +
            mail +
            ".",
        },
      ],
    },
    {
      id: "ours",
      title: "10. tinerary’s own stuff",
      blocks: [
        {
          p: "The tinerary name, logo, design and code belong to the person who runs tinerary. These terms don’t give you any right to use them, except to use tinerary itself.",
        },
      ],
    },
    {
      id: "disclaimers",
      title: "11. no promises about plans",
      blocks: [
        {
          p: "Plans are written by the people who use tinerary, and tinerary does not check them. Times, places, addresses and prices on a plan may be wrong or out of date: check anything that matters before you rely on it. Tinerary is not a party to any trip or event planned on it, and is not responsible for what happens on one.",
        },
        {
          p: "TO THE FULLEST EXTENT THE LAW ALLOWS, TINERARY IS PROVIDED “AS IS” AND “AS AVAILABLE”, WITHOUT WARRANTIES OF ANY KIND, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NON-INFRINGEMENT. WE DON’T PROMISE THAT TINERARY WILL ALWAYS BE AVAILABLE OR FREE OF ERRORS, OR THAT CONTENT WILL NEVER BE LOST.",
        },
      ],
    },
    {
      id: "liability",
      title: "12. limits on our liability",
      blocks: [
        {
          p: "TO THE FULLEST EXTENT THE LAW ALLOWS, TINERARY IS NOT LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, DATA OR GOODWILL. OUR TOTAL LIABILITY FOR ANY CLAIM ABOUT TINERARY IS LIMITED TO ONE HUNDRED UNITED STATES DOLLARS ($100).",
        },
        {
          p: "Nothing in these terms limits any right you have that the law doesn’t allow a contract to take away, including consumer protection laws where you live.",
        },
      ],
    },
    {
      id: "indemnity",
      title: "13. if someone makes a claim because of your content",
      blocks: [
        {
          p: "To the extent the law allows, you agree to cover tinerary’s reasonable costs if someone makes a claim against us because of content you posted or because you broke these terms.",
        },
      ],
    },
    {
      id: "disputes",
      title: "14. disputes",
      blocks: [
        {
          p: "Please write to us first at " +
            mail +
            "; most problems can be sorted out that way.",
        },
        {
          p: "**In the United States of America**, these terms are governed by the laws of the State of Texas. Any dispute will be settled by binding individual arbitration administered by the American Arbitration Association in San Antonio, Texas, except that either side may bring a claim in small claims court.",
        },
        {
          p: "**In the European Union, the United Kingdom and Switzerland**, if you are a consumer, the laws of your country apply, you may bring a claim in your local courts, and the arbitration clause does not apply to you. The same goes anywhere else where the law gives consumers that right.",
        },
      ],
    },
    {
      id: "changes",
      title: "15. changes to these terms",
      blocks: [
        {
          p: "When we change these terms in a way that matters, we will email account holders and show a “what changed” note at the top of this page before the change takes effect. For a change that takes away a right or could cost you money, we will give at least 30 days’ notice. If you keep using tinerary after a change takes effect, the new terms apply. If you don’t agree, you can delete your account.",
        },
      ],
    },
    {
      id: "general",
      title: "16. the rest",
      blocks: [
        {
          list: [
            "These terms and the privacy page are the whole agreement between you and tinerary.",
            "If part of these terms can’t be enforced, the rest still applies.",
            "If we don’t enforce something right away, we haven’t given up the right to.",
            "You can’t transfer these terms to someone else. We can transfer them if tinerary becomes a company or changes hands, and we will tell you if that happens.",
            "We aren’t responsible for delays or failures caused by things outside our reasonable control.",
            "These terms are written in English. If they are translated, the English version applies.",
          ],
        },
      ],
    },
    {
      id: "contact",
      title: "17. contact",
      blocks: [{ p: "Tinerary, San Antonio, Texas. Email " + mail + "." }],
    },
  ],
}
