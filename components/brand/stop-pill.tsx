import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** The ink dot that carries a stop's number. */
export function StopNumber({ number, size = "sm", className }: { number: number; size?: "sm" | "lg"; className?: string }) {
  return (
    <span className={cn("brand-stop-number", size === "lg" && "brand-stop-number-lg", className)}>
      <span className="sr-only">stop </span>
      {number}
    </span>
  )
}

/** Numbered stop pill: "1 breakfast tacos". Long names are cut with an ellipsis rather than wrapping. */
export function StopPill({ number, children, className }: { number: number; children: ReactNode; className?: string }) {
  return (
    <span className={cn("brand-stop-pill", className)}>
      <StopNumber number={number} />
      <span className="truncate">{children}</span>
    </span>
  )
}
