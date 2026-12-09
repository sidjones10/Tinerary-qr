"use client"

import { useRouter } from "next/navigation"
import { authorHref } from "@/lib/author-profile"

/**
 * An author credit that opens their profile from inside a card that is itself
 * a link. Anchors cannot nest, so this is a keyboard-reachable link role that
 * navigates on its own and keeps the click from opening the card.
 */
export function AuthorLink({ userId, children, className = "" }: { userId: string; children: React.ReactNode; className?: string }) {
  const router = useRouter()
  const go = (e: React.SyntheticEvent) => {
    e.preventDefault()
    e.stopPropagation()
    router.push(authorHref(userId))
  }
  return (
    <span
      role="link"
      tabIndex={0}
      onClick={go}
      onKeyDown={(e) => {
        if (e.key === "Enter") go(e)
      }}
      className={`cursor-pointer underline-offset-4 hover:underline ${className}`}
    >
      {children}
    </span>
  )
}
