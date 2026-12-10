import { cn } from "@/lib/utils"

/** "trip" (going somewhere) or "event" (staying in town). The only two words for the thing. */
export function TypeLabel({
  type,
  onCover = false,
  ink = false,
  className,
}: {
  type: "trip" | "event"
  /** White instead of the tint, for a label sitting on a cover image or the gradient. */
  onCover?: boolean
  /** Ink with white text, for the label in a trip page's gradient header. */
  ink?: boolean
  className?: string
}) {
  return <span className={cn("brand-type-label", onCover && "brand-type-label-on-cover", ink && "brand-type-label-ink", className)}>{type}</span>
}
