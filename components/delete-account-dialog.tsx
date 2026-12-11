"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "@/hooks/use-toast"
import { createClient } from "@/lib/supabase/client"
import { SIGNED_OUT_LINE, bannerText, confirmMatches, deleteAsk } from "@/lib/account-deletion"

/**
 * Story 36: the one place to delete an account (settings → account).
 * It asks the server to schedule the deletion; the dates are set there.
 */
export function DeleteAccountDialog() {
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState<string | null>(null)
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [scheduled, setScheduled] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTyped("")
    let cancelled = false
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data }: { data: { user: { id: string } | null } }) => {
      if (!data.user) return
      const { data: profile } = await supabase.from("my_profile").select("username").eq("id", data.user.id).maybeSingle()
      if (!cancelled) setUsername(profile?.username ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [open])

  const ask = deleteAsk(username)
  const ready = confirmMatches(typed, username)

  const schedule = async () => {
    if (!ready) return
    setBusy(true)
    try {
      const supabase = createClient()
      const { data, error } = await supabase.rpc("request_account_deletion")
      if (error) throw error
      setScheduled(String(data))
    } catch {
      toast({ title: "that didn't work", description: "nothing was deleted. try again.", variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  /** After scheduling: sign out and go home, with a full page load so nothing signed-in lingers. */
  const finish = async () => {
    setBusy(true)
    await createClient().auth.signOut().catch(() => null)
    window.location.assign("/")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (scheduled ? null : setOpen(next))}>
      <DialogTrigger asChild>
        <Button variant="destructive" className="min-h-[44px] w-full lowercase">
          delete my account
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg grid-cols-[minmax(0,1fr)] text-left lowercase [overflow-wrap:anywhere]">
        {scheduled ? (
          <>
            <DialogHeader className="pr-8 text-left">
              <DialogTitle>deletion scheduled</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 text-sm text-brand-ink">
                  <p>{bannerText(scheduled)}</p>
                  <p>{SIGNED_OUT_LINE}</p>
                </div>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button className="min-h-[44px]" onClick={finish} disabled={busy}>
                ok
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader className="pr-8 text-left">
              <DialogTitle>{ask.title}</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 text-sm text-brand-ink">
                  {ask.body.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 py-2">
              <Label htmlFor="delete-confirm">{ask.confirmLabel}</Label>
              <Input
                id="delete-confirm"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" className="min-h-[44px]" onClick={() => setOpen(false)} disabled={busy}>
                {ask.no}
              </Button>
              <Button variant="destructive" className="min-h-[44px]" onClick={schedule} disabled={busy || !ready}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {ask.yes}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
