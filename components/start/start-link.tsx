"use client"

import Link from "next/link"
import type { ComponentProps } from "react"
import { rememberStartReturn, START_HREF } from "@/lib/start-flow"

/**
 * The link every "start something" entry point uses. It notes the page it was
 * clicked on, so "close" in the flow can go back there.
 */
export function StartLink({ onClick, children, ...props }: Omit<ComponentProps<typeof Link>, "href">) {
  return (
    <Link
      {...props}
      href={START_HREF}
      onClick={(event) => {
        rememberStartReturn()
        onClick?.(event)
      }}
    >
      {children ?? "start something"}
    </Link>
  )
}
