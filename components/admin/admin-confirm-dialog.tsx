"use client"

import { useEffect, useId, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { HIDE_REASON_MAX, confirmReady, type ConfirmPlan } from "@/lib/admin-actions"

/**
 * Story 78: the one confirm every dangerous admin button opens. It names the
 * target, lists exactly what changes and what stays, says whether it can be
 * undone, and for deletes keeps the button off until the username or title
 * is typed. The plan comes from lib/admin-actions.ts; the server checks the
 * typed word again.
 */
export function AdminConfirmDialog({
  plan,
  loading = false,
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}: {
  /** What to confirm; null closes the dialog. */
  plan: ConfirmPlan | null
  /** Still counting what would be removed. */
  loading?: boolean
  busy?: boolean
  error?: string | null
  onConfirm: (input: { typed: string; reason: string }) => void
  onCancel: () => void
}) {
  const [typed, setTyped] = useState("")
  const [reason, setReason] = useState("")
  const typeId = useId()
  const reasonId = useId()

  // A new action starts empty.
  useEffect(() => {
    setTyped("")
    setReason("")
  }, [plan?.kind, plan?.target])

  const ready = !!plan && !loading && !busy && confirmReady(plan, typed, reason)
  const destructive = plan ? !plan.undoable : false

  return (
    <Dialog open={plan !== null} onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="lowercase max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto break-words" data-admin-confirm={plan?.kind}>
        {plan && (
          <>
            <DialogHeader>
              <DialogTitle className="normal-case pr-8 leading-tight">
                <span className="lowercase">{plan.title.split(plan.target)[0]}</span>
                <span className="as-typed">{plan.target}</span>
                <span className="lowercase">{plan.title.split(plan.target).slice(1).join(plan.target)}</span>
              </DialogTitle>
              <DialogDescription className="sr-only">what this will change, and whether it can be undone</DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div>
                <p className="font-semibold">this will:</p>
                {loading ? (
                  <p role="status" className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> counting what this touches…
                  </p>
                ) : (
                  <ul className={`mt-1 list-disc space-y-1 pl-5 ${destructive ? "text-red-700 dark:text-red-400" : ""}`}>
                    {plan.changes.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
              {plan.keeps.length > 0 && (
                <div>
                  <p className="font-semibold">this keeps:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                    {plan.keeps.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className={`font-semibold ${destructive ? "text-red-700 dark:text-red-400" : ""}`} data-undo={plan.undoable ? "yes" : "no"}>
                {plan.undo}
              </p>

              {plan.needsReason && (
                <div className="space-y-1">
                  <label htmlFor={reasonId} className="font-semibold">
                    reason (the owner will see this)
                  </label>
                  <Textarea
                    id={reasonId}
                    value={reason}
                    maxLength={HIDE_REASON_MAX}
                    onChange={(e) => setReason(e.target.value)}
                    rows={3}
                    className="normal-case"
                  />
                </div>
              )}

              {plan.typeToConfirm !== null && (
                <div className="space-y-1">
                  <label htmlFor={typeId}>
                    type <strong className="as-typed normal-case">{plan.typeToConfirm}</strong> to confirm
                  </label>
                  <Input
                    id={typeId}
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    className="normal-case"
                  />
                </div>
              )}

              {error && (
                <p role="alert" className="normal-case text-red-700 dark:text-red-400">
                  {error}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 flex-col-reverse sm:flex-row">
              <Button variant="outline" onClick={onCancel} disabled={busy} className="h-auto min-h-11 whitespace-normal">
                cancel
              </Button>
              <Button
                variant={destructive ? "destructive" : "default"}
                className="h-auto min-h-11 whitespace-normal"
                onClick={() => onConfirm({ typed, reason })}
                disabled={!ready}
              >
                {busy ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    working…
                  </>
                ) : (
                  plan.button
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
