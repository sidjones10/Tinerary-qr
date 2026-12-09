import type { ReactNode } from "react"

interface Props {
  eyebrow?: ReactNode
  title: ReactNode
  /** One or two short lines. Long-form copy belongs below the hero, on a plain surface. */
  lead?: ReactNode
  children?: ReactNode
}

/** Gradient hero band used at the top of the public pages. */
export function PageHero({ eyebrow, title, lead, children }: Props) {
  return (
    <section className="bg-brand">
      <div className="mx-auto max-w-4xl px-6 py-14 sm:py-20">
        {eyebrow && <p className="brand-eyebrow mb-3">{eyebrow}</p>}
        <h1 className="brand-heading text-4xl sm:text-6xl">{title}</h1>
        {lead && <p className="mt-5 max-w-2xl text-lg sm:text-xl">{lead}</p>}
        {children}
      </div>
    </section>
  )
}
