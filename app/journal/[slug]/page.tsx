import Link from "next/link"
import { Term } from "@/components/glossary-link"
import { issueLabel } from "@/lib/site-content"
import { SiteFooter } from "@/components/site/site-footer"
import { SiteHeader } from "@/components/site/site-header"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const revalidate = 300

interface PageProps {
  params: Promise<{ slug: string }>
}

async function fetchPost(slug: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("journal_posts")
    .select("slug, title, dek, body_markdown, cover_image_url, author_name, category, published_at, issue_number")
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle()
  if (error || !data) return null
  return data as {
    slug: string
    title: string
    dek: string | null
    body_markdown: string
    cover_image_url: string | null
    author_name: string | null
    category: string | null
    published_at: string | null
    issue_number: number | null
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const post = await fetchPost(slug)
  if (!post) return { title: "Journal — Tinerary" }
  return {
    title: `${post.title} — Tinerary Journal`,
    description: post.dek ?? "A dispatch from the Tinerary Journal.",
  }
}

export default async function JournalPostPage({ params }: PageProps) {
  const { slug } = await params
  const post = await fetchPost(slug)
  if (!post) notFound()

  return (
    <div className="brand-page min-h-screen">
      <SiteHeader />

      <article className="max-w-2xl mx-auto px-6 pt-16 pb-24">
        {(issueLabel(post.issue_number) || post.category) && (
          <p className="brand-eyebrow text-brand-muted mb-3">
            {issueLabel(post.issue_number) && <Term term="issue">{issueLabel(post.issue_number)}</Term>}
            {issueLabel(post.issue_number) && post.category ? " · " : ""}
            {post.category}
          </p>
        )}
        <h1 className="brand-heading normal-case text-4xl sm:text-5xl mb-4">{post.title}</h1>
        {post.dek && <p className="text-xl text-brand-muted mb-6">{post.dek}</p>}
        <p className="text-sm text-brand-muted mb-10">
          {post.author_name ?? "Tinerary"}
          {post.published_at && ` · ${new Date(post.published_at).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`}
        </p>
        {post.cover_image_url && (
          <div className="mb-10 -mx-6 sm:mx-0">
            { }
            <img src={post.cover_image_url} alt={post.title} className="w-full h-auto sm:rounded-3xl sm:border-2 sm:border-brand-ink" />
          </div>
        )}
        <div className="prose prose-neutral max-w-none prose-p:leading-relaxed whitespace-pre-wrap text-[17px] leading-relaxed">
          {post.body_markdown}
        </div>
      </article>
      <SiteFooter />
    </div>
  )
}
