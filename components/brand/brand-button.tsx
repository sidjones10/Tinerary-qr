import Link from "next/link"
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react"
import { cn } from "@/lib/utils"

type Variant = "primary" | "secondary"
type Size = "md" | "lg"

interface Common {
  /** primary: the gradient pill, one per screen. secondary: white with an ink outline. */
  variant?: Variant
  /** md is 48px tall, lg is 56px. Both clear the 44px tap target. */
  size?: Size
  children: ReactNode
  className?: string
}

type AsButton = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & { href?: undefined }
type AsLink = Common & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children" | "href"> & { href: string }

export function brandButtonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(variant === "primary" ? "btn-brand" : "btn-brand-outline", size === "lg" && "min-h-[56px] px-9 text-lg", className)
}

/** Pill button. Pass `href` to get a link that looks the same. Labels are lowercased by the style. */
export function BrandButton(props: AsButton | AsLink) {
  const { variant = "primary", size = "md", className, children, ...rest } = props
  const classes = brandButtonClass(variant, size, className)
  if (rest.href !== undefined) {
    const { href, ...anchor } = rest as Omit<AsLink, keyof Common>
    return (
      <Link href={href} className={classes} {...anchor}>
        {children}
      </Link>
    )
  }
  const { type = "button", ...button } = rest as Omit<AsButton, keyof Common>
  return (
    <button type={type} className={classes} {...button}>
      {children}
    </button>
  )
}
