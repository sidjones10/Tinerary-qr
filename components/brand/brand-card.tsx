import type { ElementType, HTMLAttributes } from "react"
import { cn } from "@/lib/utils"

interface BrandCardProps extends HTMLAttributes<HTMLElement> {
  /** Element to render. Use "article", "li" or "section" where that is what the card is. */
  as?: ElementType
  /** No offset shadow: for a card nested inside another card. */
  flat?: boolean
  /** The picked card in a set: heavier outline and a pink offset shadow. */
  selected?: boolean
}

/** White card with the 2px ink outline and hard offset shadow. A working surface: never the gradient. */
export function BrandCard({ as: Tag = "div", flat = false, selected = false, className, ...props }: BrandCardProps) {
  return (
    <Tag
      className={cn(flat ? "brand-card-flat" : "brand-card", selected && "brand-selected-ring", className)}
      {...props}
    />
  )
}
