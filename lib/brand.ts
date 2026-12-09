/**
 * Brand tokens, for the places CSS variables cannot reach (the theme-color
 * meta tag, generated link-preview images, inline-styled error pages).
 * Everything else should use the CSS tokens in app/globals.css, which these
 * values mirror: `bg-brand`, `bg-brand-vivid`, `text-brand`, etc.
 *
 * The brand's primary visual is the orange -> pink gradient from the
 * discovery feed. It exists in two strengths:
 *
 *  - VIVID: the feed's original stops. Decoration only (trip-cover fallbacks
 *    under a scrim, accents). White text on it fails WCAG AA (2.8:1 at the
 *    orange end, 3.5:1 at the pink end).
 *  - STRONG: the same hues darkened until white text clears AA everywhere
 *    along the ramp (lowest point 4.87:1). Use this for anything that carries
 *    text or icons: hero backgrounds, primary buttons.
 */
export const BRAND_ORANGE_VIVID = "#f97316"
export const BRAND_PINK_VIVID = "#ec4899"
export const BRAND_ORANGE = "#c8450d"
export const BRAND_PINK = "#d42372"

export const BRAND_GRADIENT = `linear-gradient(135deg, ${BRAND_ORANGE} 0%, ${BRAND_PINK} 100%)`
export const BRAND_GRADIENT_VIVID = `linear-gradient(135deg, ${BRAND_ORANGE_VIVID} 0%, ${BRAND_PINK_VIVID} 100%)`

/** Browser chrome / PWA theme colour. */
export const BRAND_THEME_COLOR = BRAND_PINK
