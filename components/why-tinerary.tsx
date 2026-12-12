"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { WHY_TINERARY_KEY, withDefaults, type SiteContent } from "@/lib/site-content"
import { DISCOVER_PATH, HOME_COPY, shortLines } from "@/lib/homepage"

/**
 * The homepage "why tinerary" section, under the featured trips (story 98).
 * Its copy is the `home.why_tinerary` row of site_content, edited at
 * /admin/content, shown one short line per sentence and followed by a
 * "steal a trip" button.
 */
export function WhyTinerary() {
  const [content, setContent] = useState<SiteContent | null>(null)

  useEffect(() => {
    let cancelled = false
    const settle = (rows: SiteContent[] | null) =>
      !cancelled && setContent(withDefaults([WHY_TINERARY_KEY], rows)[WHY_TINERARY_KEY])
    createClient()
      .from("site_content")
      .select("key, title, body")
      .eq("key", WHY_TINERARY_KEY)
      .then(({ data }: { data: SiteContent[] | null }) => settle(data), () => settle(null))
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section aria-labelledby="why-heading" className="mx-auto max-w-3xl px-6 py-14 sm:py-20" aria-busy={!content}>
      <h2 id="why-heading" className="brand-heading text-3xl sm:text-4xl">
        {content?.title ?? "why tinerary"}
      </h2>
      <div className="mt-5 min-h-[12rem] space-y-1 text-lg leading-relaxed sm:text-xl">
        {content && shortLines(content.body).map((line, i) => <p key={i}>{line}</p>)}
      </div>
      <Link href={DISCOVER_PATH} className="btn-brand mt-8">
        {HOME_COPY.steal}
      </Link>
    </section>
  )
}
