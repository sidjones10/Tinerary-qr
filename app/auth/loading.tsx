import { Loader2 } from "lucide-react"

export default function AuthLoading() {
  return (
    <div className="brand-page flex min-h-screen items-center justify-center lowercase !bg-[var(--brand-tint)]">
      <div className="text-center">
        <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
        <p className="mt-2 text-brand-muted">loading…</p>
      </div>
    </div>
  )
}
