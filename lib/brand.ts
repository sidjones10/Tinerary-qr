/**
 * Brand tokens, for the places CSS variables cannot reach (the theme-color
 * meta tag, generated link-preview images, inline-styled error pages).
 * Everything else should use the CSS tokens in app/globals.css, which these
 * values mirror: `bg-brand`, `brand-card`, `brand-heading`, `btn-brand`, etc.
 *
 * Source of truth: the approved "playful" mockups for the start-something
 * flow (V.2). One gradient, pink -> orange, carrying ink text (7.4:1 at the
 * pink end, 8.9:1 at the orange end).
 */
export const BRAND_PINK = "#ff6fa5"
export const BRAND_ORANGE = "#ff9a4d"
export const BRAND_INK = "#1f1420"
export const BRAND_MUTED = "#5f4f5a"
/** Text and icons placed on the gradient. */
export const BRAND_ON_GRADIENT = BRAND_INK
export const BRAND_TINT = "#fbf0f3"

export const BRAND_GRADIENT = `linear-gradient(135deg, ${BRAND_PINK} 0%, ${BRAND_ORANGE} 100%)`

/** Browser chrome / PWA theme colour. */
export const BRAND_THEME_COLOR = BRAND_PINK

/**
 * Where the gradient may be used. Everything else is a working surface and
 * stays white (or the pale tint for chips).
 */
export const BRAND_GRADIENT_USES = ["page header", "cover", "primary button", "selected state"] as const

/**
 * Type scale, mirroring --brand-text-* in app/globals.css. Sizes in px for
 * the places CSS cannot reach (generated images, emails).
 */
export const BRAND_TYPE_SCALE = {
  display: { size: 34, sizeMd: 56, lineHeight: 1.08 },
  title: { size: 32, sizeMd: 44, lineHeight: 1.15 },
  heading: { size: 24, lineHeight: 1.2 },
  subheading: { size: 18, lineHeight: 1.2 },
  body: { size: 16, lineHeight: 1.5 },
  small: { size: 14, lineHeight: 1.45 },
  label: { size: 13, lineHeight: 1.25 },
} as const
