/**
 * Brand tokens, for the places CSS variables cannot reach (the theme-color
 * meta tag, generated link-preview images, inline-styled error pages).
 * Everything else should use the CSS tokens in app/globals.css, which these
 * values mirror: `bg-brand`, `brand-card`, `brand-heading`, `btn-brand`, etc.
 *
 * Source of truth: the approved "playful" mockups for the start-something
 * flow. One gradient, pink -> orange; white text on it clears WCAG AA at both
 * ends (4.75:1 pink, 4.73:1 orange).
 */
export const BRAND_PINK = "#db1f6b"
export const BRAND_ORANGE = "#c84a0a"
export const BRAND_INK = "#1f1420"
export const BRAND_MUTED = "#5f4f5a"
export const BRAND_TINT = "#fbf0f3"

export const BRAND_GRADIENT = `linear-gradient(135deg, ${BRAND_PINK} 0%, ${BRAND_ORANGE} 100%)`

/** Browser chrome / PWA theme colour. */
export const BRAND_THEME_COLOR = BRAND_PINK
