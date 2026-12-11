"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"

type State = { kind: "idle" } | { kind: "busy" } | { kind: "done"; emailed: boolean; already: boolean } | { kind: "error"; message: string }

export function NotMeButton({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "idle" })

  const signOutEverywhere = async () => {
    setState({ kind: "busy" })
    try {
      const res = await fetch("/api/auth/revoke-sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setState({ kind: "error", message: body.error || "that didn't work. reset your password instead." })
        return
      }
      setState({ kind: "done", emailed: !!body.emailed, already: !!body.already })
    } catch {
      setState({ kind: "error", message: "that didn't work. check your connection and try again." })
    }
  }

  if (state.kind === "done") {
    return (
      <div className="mt-5 space-y-3 text-base" role="status">
        <p>
          {state.already
            ? "this was already done. you were signed out everywhere."
            : "done. you're signed out everywhere and your old password no longer works."}
        </p>
        <p>
          {state.emailed
            ? "check your email for a link to pick a new password."
            : "pick a new password to get back in."}
        </p>
        <Link href="/auth/forgot-password" className="underline">
          {state.emailed ? "no email? send another" : "pick a new password"}
        </Link>
      </div>
    )
  }

  return (
    <div className="mt-5 space-y-3">
      <Button
        type="button"
        className="btn-sunset h-11 w-full"
        onClick={signOutEverywhere}
        disabled={!token || state.kind === "busy"}
      >
        {state.kind === "busy" ? "signing out everywhere…" : "sign out everywhere"}
      </Button>
      {!token && <p className="text-base">this link is missing its code. reset your password instead.</p>}
      {state.kind === "error" && (
        <p className="text-base" role="alert">
          {state.message}{" "}
          <Link href="/auth/forgot-password" className="underline">
            reset your password
          </Link>
        </p>
      )}
      <p className="text-sm">
        if it was you, close this page. nothing changes.
      </p>
    </div>
  )
}
