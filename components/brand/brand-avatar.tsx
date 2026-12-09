import { cn } from "@/lib/utils"

const SIZES = {
  sm: "h-7 w-7 text-xs",
  md: "h-10 w-10 text-base",
  lg: "h-20 w-20 text-2xl",
} as const

/**
 * A person's picture, or their initial when there is none. Decorative by
 * default because the name is normally printed beside it; pass `label` when
 * the avatar stands alone.
 */
export function BrandAvatar({
  name,
  src,
  size = "md",
  label,
  className,
}: {
  name: string
  src?: string | null
  size?: keyof typeof SIZES
  label?: string
  className?: string
}) {
  const initial = name.trim().charAt(0) || "?"
  return (
    <span
      className={cn("brand-avatar", SIZES[size], className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        initial
      )}
    </span>
  )
}
