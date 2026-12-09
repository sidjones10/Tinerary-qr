import type { Metadata } from "next"
import Link from "next/link"
import { pickHref, planHref } from "@/lib/start-flow"
import { StartClose } from "@/components/start/start-close"

export const metadata: Metadata = {
  title: "Start something | Tinerary",
  description: "Start a trip or an event, pick a starter, and send one link to the group chat.",
}

const CHOICES = [
  {
    kind: "trip" as const,
    name: "trip",
    heading: "going somewhere",
    example: "like “3 days in NYC”",
    cta: "start a trip",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M15.5 8.5l-2 5-5 2 2-5z" />
      </>
    ),
  },
  {
    kind: "plan" as const,
    name: "event",
    heading: "staying in town",
    example: "like “birthday dinner Saturday”",
    cta: "start an event",
    icon: (
      <>
        <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
  },
]

/** Step 1 of 3: trip or event? */
export default function StartPage() {
  return (
    <div className="brand-page flex min-h-screen flex-col">
      <header className="bg-brand rounded-b-[28px] px-5 pb-7 pt-5 md:rounded-none md:px-[5%] md:pb-11 md:pt-7">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-7 md:gap-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/" className="brand-wordmark text-xl no-underline md:text-2xl" aria-label="Tinerary home">
              tinerary
            </Link>
            <span className="flex items-center gap-2">
              <span className="text-[13px] font-semibold md:text-sm">step 1 of 3</span>
              <StartClose />
            </span>
          </div>
          <h1 className="brand-heading text-[34px] leading-[1.08] md:text-[3.5rem]">what are we starting?</h1>
        </div>
      </header>

      <main className="p-5 md:px-[5%] md:pb-10 md:pt-8">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-3.5 md:gap-5">
          <p className="text-[15px] leading-[22px] text-brand-muted md:text-[17px] md:leading-[26px]">
            pick one. you can switch later.
          </p>
          <div className="flex flex-col gap-3.5 md:flex-row md:flex-wrap md:gap-5">
            {CHOICES.map((choice) => (
              <Link
                key={choice.kind}
                href={pickHref(choice.kind)}
                className="flex flex-col overflow-hidden rounded-3xl border-2 border-brand-ink bg-white text-brand-ink no-underline md:flex-[1_1_300px] md:rounded-[28px]"
              >
                <span className="bg-brand-soft flex h-[72px] items-center gap-2.5 px-4 md:h-[120px] md:gap-3.5 md:px-7">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="h-7 w-7 md:h-10 md:w-10"
                  >
                    {choice.icon}
                  </svg>
                  <span className="font-display text-[26px] font-bold md:text-4xl">{choice.name}</span>
                </span>
                <span className="flex flex-col gap-1.5 p-4 md:gap-2 md:px-7 md:py-6">
                  <span className="font-display text-xl font-bold leading-[26px] md:text-[26px] md:leading-8">
                    {choice.heading}
                  </span>
                  <span className="text-[15px] leading-[22px] text-brand-muted md:text-[17px] md:leading-[26px]">
                    {choice.example}
                  </span>
                  <span className="mt-1 text-[15px] font-semibold leading-[22px] underline underline-offset-[3px] md:mt-2 md:text-base">
                    {choice.cta}
                  </span>
                </span>
              </Link>
            ))}
          </div>
          <Link
            href={planHref("plan")}
            className="flex min-h-[44px] items-center justify-center self-center px-3 text-[15px] font-semibold text-brand-ink underline underline-offset-[3px] md:text-base"
          >
            start from scratch
          </Link>
        </div>
      </main>
    </div>
  )
}
