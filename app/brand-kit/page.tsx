import type { Metadata } from "next"
import type { ReactNode } from "react"
import {
  BrandAvatar,
  BrandButton,
  BrandCard,
  DayCard,
  SkeletonAvatar,
  SkeletonCard,
  SkeletonDayCard,
  SkeletonRegion,
  SkeletonText,
  StopPill,
  TypeLabel,
} from "@/components/brand"

export const metadata: Metadata = {
  title: "brand kit",
  robots: { index: false, follow: false },
}

const COLOURS = [
  { name: "pink", token: "--brand-pink", value: "#ff6fa5" },
  { name: "orange", token: "--brand-orange", value: "#ff9a4d" },
  { name: "ink", token: "--brand-ink", value: "#1f1420" },
  { name: "muted", token: "--brand-muted", value: "#5f4f5a" },
  { name: "pink text", token: "--brand-pink-text", value: "#db1f6b" },
  { name: "line", token: "--brand-line", value: "#e8dde3" },
  { name: "tint", token: "--brand-tint", value: "#fbf0f3" },
  { name: "surface", token: "--brand-surface", value: "#ffffff" },
]

const TYPE = [
  { cls: "brand-heading brand-text-display", name: "display", note: "34 / 56px" },
  { cls: "brand-heading brand-text-title", name: "title", note: "32 / 44px" },
  { cls: "brand-heading brand-text-heading", name: "heading", note: "24px" },
  { cls: "brand-heading brand-text-subheading", name: "subheading", note: "18px" },
  { cls: "brand-text-body", name: "body", note: "16px" },
  { cls: "brand-text-small text-brand-muted", name: "small", note: "14px" },
  { cls: "brand-text-label font-semibold", name: "label", note: "13px" },
]

const STOPS = [
  { id: "1", title: "breakfast tacos", time: "9:00 am", place: "the pearl" },
  { id: "2", title: "river walk, the quiet end", place: "king william" },
  { id: "3", title: "dinner" },
]

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="brand-heading brand-text-heading">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/**
 * Every shared token and component on one page, for checking them against
 * the approved designs. Not linked from anywhere and not indexed.
 */
export default function BrandKitPage() {
  return (
    <div className="brand-page min-h-screen pb-16">
      <header className="bg-brand px-5 pb-8 pt-6 sm:px-[5%] sm:pb-11">
        <div className="mx-auto max-w-4xl">
          <p className="brand-eyebrow">shared tokens and components</p>
          <h1 className="brand-heading brand-text-display mt-1">brand kit</h1>
          <p className="brand-text-body mt-3 max-w-xl">
            the gradient is for page headers, covers, primary buttons and selected states. everything people read or
            type into is white.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 sm:px-[5%]">
        <Section title="gradient">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="bg-brand flex h-24 items-end rounded-brand-card p-4">
              <span className="brand-text-label font-semibold">gradient, with ink text</span>
            </div>
            <div className="bg-brand-soft flex h-24 items-end rounded-brand-card p-4">
              <span className="brand-text-label font-semibold">soft gradient, for an unselected header</span>
            </div>
          </div>
        </Section>

        <Section title="colours">
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {COLOURS.map((c) => (
              <li key={c.token}>
                <div className="h-16 rounded-brand-inner border-2 border-brand-line" style={{ background: `var(${c.token})` }} />
                <p className="brand-text-label mt-2 font-semibold">{c.name}</p>
                <p className="brand-text-label text-brand-muted">{c.value}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="type scale">
          <ul className="flex flex-col gap-4">
            {TYPE.map((t) => (
              <li key={t.name} className="flex flex-col gap-1 border-b border-brand-line pb-4 sm:flex-row sm:items-baseline sm:justify-between">
                <span className={t.cls}>where are we going?</span>
                <span className="brand-text-label shrink-0 text-brand-muted">
                  {t.name} · {t.note}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="buttons">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <BrandButton>start something</BrandButton>
            <BrandButton variant="secondary">copy link</BrandButton>
            <BrandButton size="lg">send it</BrandButton>
            <BrandButton variant="secondary" size="lg">
              share
            </BrandButton>
            <BrandButton disabled>not yet</BrandButton>
            <BrandButton variant="secondary" disabled>
              not yet
            </BrandButton>
          </div>
        </Section>

        <Section title="cards">
          <div className="grid gap-6 sm:grid-cols-3">
            <BrandCard className="p-4">
              <p className="brand-heading brand-text-subheading">card</p>
              <p className="brand-text-small mt-1 text-brand-muted">white, ink outline, offset shadow.</p>
            </BrandCard>
            <BrandCard selected className="overflow-hidden">
              <div className="brand-selected px-4 py-3">
                <p className="brand-heading brand-text-subheading">selected</p>
              </div>
              <p className="brand-text-small p-4 text-brand-muted">the picked one of a set.</p>
            </BrandCard>
            <BrandCard flat className="p-4">
              <p className="brand-heading brand-text-subheading">flat</p>
              <p className="brand-text-small mt-1 text-brand-muted">for a card inside a card.</p>
            </BrandCard>
          </div>
        </Section>

        <Section title="type label and stop pill">
          <div className="flex flex-wrap items-center gap-3">
            <TypeLabel type="trip" />
            <TypeLabel type="event" />
            <span className="bg-brand inline-flex rounded-brand-inner p-3">
              <TypeLabel type="trip" onCover />
            </span>
            <StopPill number={1}>breakfast tacos</StopPill>
            <StopPill number={2}>river walk</StopPill>
            <StopPill number={12}>a stop with a very long name that has to be cut short</StopPill>
          </div>
        </Section>

        <Section title="day card">
          <div className="grid gap-6 sm:grid-cols-2">
            <DayCard heading="day 1" detail="sat, feb 27" stops={STOPS} />
            <DayCard heading="day 2" detail="no date yet" stops={[]} />
          </div>
        </Section>

        <Section title="avatar">
          <div className="flex flex-wrap items-center gap-4">
            <BrandAvatar name="Sam" size="sm" />
            <BrandAvatar name="Sam" />
            <BrandAvatar name="Sam" size="lg" label="Sam" />
            <span className="flex items-center gap-2">
              <BrandAvatar name="Winston" size="sm" />
              <span className="brand-text-small">made by winston</span>
            </span>
          </div>
        </Section>

        <Section title="skeleton loaders">
          <SkeletonRegion label="loading examples" className="grid gap-6 sm:grid-cols-3">
            <SkeletonCard />
            <SkeletonDayCard />
            <div className="flex items-start gap-3">
              <SkeletonAvatar />
              <SkeletonText lines={3} className="flex-1" />
            </div>
          </SkeletonRegion>
        </Section>
      </main>
    </div>
  )
}
