"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { WHY_TINERARY_KEY, paragraphs, withDefaults, type SiteContent } from "@/lib/site-content"

/**
 * The homepage "Why Tinerary" section. Its copy is the `home.why_tinerary`
 * row of site_content, edited at /admin/content.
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
    <section aria-labelledby="why-heading" className="mx-auto max-w-3xl px-6 py-16 sm:py-20" aria-busy={!content}>
      <h2 id="why-heading" className="brand-heading text-3xl sm:text-4xl">
        {content?.title ?? "Why Tinerary"}
      </h2>
      <div className="mt-5 min-h-[7rem] space-y-4 text-lg leading-relaxed sm:text-xl">
        {content && paragraphs(content.body).map((text, i) => <p key={i}>{text}</p>)}
      </div>
    </section>
  )
}
