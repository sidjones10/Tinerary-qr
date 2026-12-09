import Link from "next/link"
import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"
import { PageHero } from "@/components/site/page-hero"
import { SiteFooter } from "@/components/site/site-footer"
import { FoundersListSignup } from "@/components/founders-list-signup"

export const metadata: Metadata = {
  title: "Journal — Tinerary",
  description: "Dispatches, essays, and founder notes from Tinerary.",
}

export const revalidate = 300

interface JournalPost {
  slug: string
  title: string
  dek: string | null
  cover_image_url: string | null
  author_name: string | null
  category: string | null
  published_at: string | null
}

async function fetchPosts(): Promise<JournalPost[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("journal_posts")
    .select("slug, title, dek, cover_image_url, author_name, category, published_at")
    .eq("is_published", true)
    .order("published_at", { ascending: false })
    .limit(50)
  if (error || !data) return []
  return data as JournalPost[]
}

export default async function JournalPage() {
  const posts = await fetchPosts()

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <header className="border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between text-sm tracking-[0.2em] uppercase">
          <Link href="/">Tinerary</Link>
          <nav className="flex items-center gap-5">
            <Link href="/browse" className="hover:opacity-70">Browse</Link>
            <Link href="/auteurs" className="hover:opacity-70">Auteurs</Link>
            <Link href="/press" className="hover:opacity-70">Press</Link>
          </nav>
        </div>
      </header>

      <PageHero
        eyebrow="The Journal"
        title="Dispatches."
        lead="Essays, auteur notes, and reading-room readouts."
      />

      <main className="max-w-3xl mx-auto px-6 pt-12 pb-24">
        {posts.length === 0 ? (
          <div className="brand-card px-6 py-12 sm:p-12 text-center">
            <h2 className="brand-heading text-2xl mb-3">The first dispatch is on its way.</h2>
            <p className="text-neutral-700 mb-8 max-w-md mx-auto">
              Nothing published yet. Leave your email and we'll send it to you when it lands.
            </p>
            <FoundersListSignup
              source="journal-empty"
              tone="light"
              placeholder="you@example.com"
              buttonLabel="Tell me when it's out"
            />
          </div>
        ) : (
          <ul className="divide-y divide-neutral-200">
            {posts.map((post) => (
              <li key={post.slug} className="py-8">
                <Link href={`/journal/${post.slug}`} className="group flex flex-col sm:flex-row gap-6">
                  {post.cover_image_url && (
                    <div className="sm:w-48 aspect-[4/3] bg-neutral-100 overflow-hidden flex-shrink-0 rounded-xl">
                      { }
                      <img
                        src={post.cover_image_url}
                        alt={post.title}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                      />
                    </div>
                  )}
                  <div className="flex-1">
                    {post.category && (
                      <p className="brand-eyebrow text-brand mb-2">{post.category}</p>
                    )}
                    <h2 className="text-2xl font-bold leading-snug mb-2 group-hover:underline">{post.title}</h2>
                    {post.dek && <p className="text-base text-neutral-700 mb-3">{post.dek}</p>}
                    <p className="text-sm text-neutral-600">
                      {post.author_name ?? "Tinerary"}
                      {post.published_at && ` · ${new Date(post.published_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })}`}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
