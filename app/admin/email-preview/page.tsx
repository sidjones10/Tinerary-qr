"use client"

import { useState, useEffect } from "react"
import { Mail, Loader2, Send } from "lucide-react"
import { Button } from "@/components/ui/button"

interface TemplateInfo {
  id: string
  label: string
  subject: string
}

/**
 * Story 48: every template here is rendered by the function that really
 * sends it, so this is exactly what people get. "send a test to me" goes to
 * the signed-in admin's own address only.
 */
export default function EmailPreviewPage() {
  const [templates, setTemplates] = useState<TemplateInfo[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [htmlContent, setHtmlContent] = useState<string>("")
  const [testState, setTestState] = useState<"idle" | "sending" | "sent" | "failed">("idle")
  const [testError, setTestError] = useState<string>("")

  useEffect(() => {
    fetch("/api/admin/email-preview")
      .then((r) => r.json())
      .then((data) => {
        setTemplates(data.templates ?? [])
        if (data.templates?.length > 0) {
          setSelected(data.templates[0].id)
        }
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!selected) return
    setHtmlContent("")
    setTestState("idle")
    fetch(`/api/admin/email-preview?template=${encodeURIComponent(selected)}`)
      .then((r) => r.text())
      .then(setHtmlContent)
  }, [selected])

  async function sendTestToMe() {
    if (!selected) return
    setTestState("sending")
    setTestError("")
    try {
      const res = await fetch("/api/admin/test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template: selected }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        setTestError(data.error || "couldn't send the test")
        setTestState("failed")
        return
      }
      setTestState("sent")
    } catch {
      setTestError("couldn't send the test")
      setTestState("failed")
    }
  }

  const selectedTemplate = templates.find((t) => t.id === selected)

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#ffb88c] mx-auto mb-4" />
          <p className="text-[#2c2420]/60">loading emails...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 lg:p-8 max-w-[1400px] mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl lg:text-3xl font-bold text-[#2c2420] tracking-tight">email previews</h1>
        <p className="text-[#2c2420]/50 text-sm mt-1">
          each email exactly as the app sends it, with sample details. nothing is sent unless you send a test to yourself.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {templates.map((t) => (
          <button
            key={t.id}
            onClick={() => setSelected(t.id)}
            aria-pressed={selected === t.id}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-xl transition-all ${
              selected === t.id
                ? "bg-[#2c2420] text-white shadow-sm"
                : "bg-white/60 dark:bg-card/60 text-[#2c2420]/60 hover:text-[#2c2420] hover:bg-[#ffb88c]/10 border border-[#2c2420]/5"
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {selected && selectedTemplate && (
        <div className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#2c2420]/5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-semibold text-[#2c2420]">subject:</span>
              <span className="text-[#2c2420]/70 break-words">{selectedTemplate.subject}</span>
            </div>
            <div className="flex items-center gap-3">
              {testState === "sent" && <span className="text-sm text-[#2c2420]/70" role="status">sent to your own address</span>}
              {testState === "failed" && <span className="text-sm text-red-700" role="alert">{testError}</span>}
              <Button size="sm" onClick={sendTestToMe} disabled={testState === "sending"}>
                {testState === "sending" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span className="ml-1.5">send a test to me</span>
              </Button>
            </div>
          </div>
          <iframe
            key={selected}
            srcDoc={htmlContent}
            title={`preview: ${selectedTemplate.label}`}
            sandbox=""
            className="w-full border-0"
            style={{ height: "80vh" }}
          />
        </div>
      )}
    </div>
  )
}
