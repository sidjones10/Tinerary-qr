"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { DEFAULT_CONTENT, type SiteContent } from "@/lib/site-content"

const WHERE: Record<string, string> = {
  "home.why_tinerary": "Homepage, “Why Tinerary” section (also shown on /about)",
  "about.auteur": "/about, the “auteur” explainer (one paragraph)",
  "about.season": "/about, the “season” explainer (one paragraph)",
  "about.issue": "/about, the “issue” explainer (one paragraph)",
  "discover.photos_switch_min_percent": "Discover: % of plans that need cover photos before the plans / photos switch shows (body is the number; also on Settings)",
}

/** Internal: edit the site copy that lives in site_content. Admin accounts only (enforced in the database). */
export default function AdminContentPage() {
  const [rows, setRows] = useState<SiteContent[] | null>(null)
  const [saving, setSaving] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    createClient()
      .from("site_content")
      .select("key, title, body")
      .order("key")
      .then(({ data, error: loadError }: { data: SiteContent[] | null; error: unknown }) => {
        if (loadError) setError("Couldn't load the copy. Refresh to try again.")
        setRows(data ?? [])
      })
  }, [])

  function change(key: string, patch: Partial<SiteContent>) {
    setRows((current) => current?.map((row) => (row.key === key ? { ...row, ...patch } : row)) ?? null)
    setNotice("")
  }

  async function save(row: SiteContent) {
    if (!row.title.trim() || !row.body.trim()) {
      setError("A heading and some copy are both needed.")
      return
    }
    setSaving(row.key)
    setError("")
    const supabase = createClient()
    const { data: auth } = await supabase.auth.getUser()
    const { data, error: saveError } = await supabase
      .from("site_content")
      .update({ title: row.title.trim(), body: row.body.trim(), updated_at: new Date().toISOString(), updated_by: auth.user?.id ?? null })
      .eq("key", row.key)
      .select("key")
    setSaving("")
    if (saveError || !data?.length) {
      setError(saveError?.message || "That didn't save. Only admin accounts can edit site copy.")
      return
    }
    setNotice(`Saved. It's live on the site now.`)
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-bold">Site copy</h1>
      <p className="mt-1 text-sm text-muted-foreground">Edits go live as soon as they are saved. Leave a blank line between paragraphs.</p>

      {notice && (
        <p role="status" className="mt-4 rounded-md border border-green-600 bg-green-50 px-3 py-2 text-sm text-green-900">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-600 bg-red-50 px-3 py-2 text-sm text-red-900">
          {error}
        </p>
      )}
      {rows === null && <p className="mt-6 text-sm text-muted-foreground">Loading…</p>}

      <div className="mt-6 space-y-6">
        {rows?.map((row) => (
          <section key={row.key} className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground">{WHERE[row.key] ?? row.key}</p>
            <label htmlFor={`title-${row.key}`} className="mt-3 block text-sm font-medium">
              Heading
            </label>
            <input
              id={`title-${row.key}`}
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={row.title}
              maxLength={80}
              onChange={(e) => change(row.key, { title: e.target.value })}
            />
            <label htmlFor={`body-${row.key}`} className="mt-3 block text-sm font-medium">
              Copy
            </label>
            <textarea
              id={`body-${row.key}`}
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
              rows={5}
              value={row.body}
              onChange={(e) => change(row.key, { body: e.target.value })}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => save(row)}
                disabled={saving === row.key}
                className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
              >
                {saving === row.key ? "Saving…" : "Save"}
              </button>
              {DEFAULT_CONTENT[row.key] && (
                <button
                  type="button"
                  onClick={() => change(row.key, { title: DEFAULT_CONTENT[row.key].title, body: DEFAULT_CONTENT[row.key].body })}
                  className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted"
                >
                  Put the original back
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
