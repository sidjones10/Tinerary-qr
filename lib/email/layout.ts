/**
 * The one email layout (story 41). Every email Tinerary sends is built here:
 * a text wordmark in one header band, the body, at most one primary button,
 * and a footer. Colours come from the story 6 tokens in lib/brand.ts.
 *
 *   emailLayout({ preheader, heading?, body, button?, footerNote? })
 *     -> { html, text }
 *
 * - `body` is trusted HTML: escape anything a user typed with escapeHtml().
 *   Use plain <p>, <ul>/<li>, <strong>, <a>; the layout styles them. For a
 *   box of details use emailCard().
 * - The gradient has a solid pink fallback (bgcolor + background-color) for
 *   clients that drop gradients, such as Outlook. Ink text on both.
 * - No web-font imports: most clients ignore @import. The wordmark asks for
 *   the site's heading font and falls back to the system stack.
 * - `text` is the plain-text part. Pass it to Resend as `text`; the shared
 *   Resend client in lib/email-notifications.ts fills it in from the HTML
 *   when a sender forgets.
 */
import {
  BRAND_PINK,
  BRAND_INK,
  BRAND_MUTED,
  BRAND_TINT,
  BRAND_GRADIENT,
} from "@/lib/brand"

export const EMAIL_FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
/** The site's heading font first; only shows where it is installed. */
export const EMAIL_HEADING_STACK = `'Space Grotesk', ${EMAIL_FONT_STACK}`

const LINE = "#e8dde3"
const PINK_TEXT = "#db1f6b" // --brand-pink-text, readable on white
const DARK_BG = "#1f1420"
const DARK_CARD = "#2b1f2c"
const DARK_TEXT = "#f6eef2"
const DARK_MUTED = "#cdbdc7"
const DARK_LINK = "#ff8fbb"

export interface EmailButton {
  label: string
  url: string
}

export interface EmailLayoutInput {
  /** Shown after the subject in the inbox list. Write one for every email. */
  preheader: string
  /** Lowercase headline at the top of the body. */
  heading?: string
  /** Trusted HTML. Escape user-typed text first. */
  body: string
  /** The one primary button. */
  button?: EmailButton
  /** A plain, outlined second answer, for a question with two (story 115). */
  secondButton?: EmailButton
  /** Small line in the footer, e.g. why they got this email. Trusted HTML. */
  footerNote?: string
}

export interface RenderedEmail {
  html: string
  text: string
}

/** A pale box for details (date, place, device). Trusted HTML inside. */
export function emailCard(inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-card" style="margin:0 0 20px;border-collapse:separate;">
  <tr><td class="em-card-cell" bgcolor="${BRAND_TINT}" style="background-color:${BRAND_TINT};border:2px solid ${LINE};border-radius:16px;padding:16px 20px;font-size:16px;line-height:1.5;color:${BRAND_INK};">${inner}</td></tr>
</table>`
}

function attr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function textOnly(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function buttonHtml(button: EmailButton, plain = false): string {
  const href = attr(button.url)
  // Bulletproof button: a table cell carries the colour so Outlook keeps it;
  // the link fills it so the whole 44px is tappable. Padding plus a 22px line
  // makes 44px, and a long label that wraps at 375px stays one block.
  const fill = plain ? "#ffffff" : BRAND_PINK
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;" data-email-button>
  <tr>
    <td align="center" height="44" bgcolor="${fill}" class="em-btn-cell" style="background-color:${fill};${plain ? "" : `background-image:${BRAND_GRADIENT};`}border:2px solid ${BRAND_INK};border-radius:9999px;mso-padding-alt:0 28px;">
      <a href="${href}" class="em-btn" style="display:inline-block;min-height:44px;box-sizing:border-box;line-height:22px;padding:11px 28px;font-family:${EMAIL_HEADING_STACK};font-size:16px;font-weight:700;color:${BRAND_INK};text-decoration:none;border-radius:9999px;">${textOnly(button.label)}</a>
    </td>
  </tr>
</table>`
}

export function emailLayout(input: EmailLayoutInput): RenderedEmail {
  const { preheader, heading, body, button, secondButton, footerNote } = input
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${textOnly(heading || "tinerary")}</title>
<style>
  body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  body { margin: 0; padding: 0; width: 100% !important; background-color: #ffffff; }
  .em-body p { margin: 0 0 16px; }
  .em-body ul, .em-body ol { margin: 0 0 16px; padding-left: 20px; }
  .em-body li { margin: 0 0 6px; }
  .em-body a { color: ${PINK_TEXT}; }
  .em-body h2, .em-body h3 { font-family: ${EMAIL_HEADING_STACK}; font-size: 18px; line-height: 1.3; margin: 0 0 8px; color: ${BRAND_INK}; }
  /* Old template classes, until stories 42-50 rewrite each body. */
  .em-body .masthead { background: none !important; padding: 0 !important; text-align: left !important; }
  .em-body .masthead h1 { font-family: ${EMAIL_HEADING_STACK} !important; font-size: 24px !important; line-height: 1.2 !important; color: ${BRAND_INK} !important; margin: 0 0 8px !important; }
  .em-body .masthead p, .em-body .masthead .subtitle { font-size: 16px !important; color: ${BRAND_MUTED} !important; margin: 0 0 16px !important; }
  .em-body .stamp { display: none !important; }
  .em-body .body-content { padding: 0 !important; }
  .em-body .divider { border: 0; border-top: 2px solid ${LINE}; margin: 24px 0; }
  .em-body .cta-btn { display: inline-block; min-height: 44px; line-height: 44px !important; padding: 0 28px !important; background-color: ${BRAND_PINK} !important; background-image: ${BRAND_GRADIENT} !important; color: ${BRAND_INK} !important; border: 2px solid ${BRAND_INK}; border-radius: 9999px !important; font-family: ${EMAIL_HEADING_STACK} !important; font-size: 16px !important; font-weight: 700; text-decoration: none; }
  .em-body .info-card { background-color: ${BRAND_TINT} !important; border: 2px solid ${LINE} !important; border-radius: 16px !important; padding: 16px 20px; margin: 0 0 20px; }
  .em-body .detail-label { font-weight: 700; color: ${BRAND_INK} !important; }
  @media (max-width: 480px) {
    .em-pad { padding-left: 20px !important; padding-right: 20px !important; }
  }
  @media (prefers-color-scheme: dark) {
    body, .em-page { background-color: ${DARK_BG} !important; }
    .em-main { background-color: ${DARK_BG} !important; }
    .em-body, .em-body p, .em-body li, .em-heading, .em-body h2, .em-body h3 { color: ${DARK_TEXT} !important; }
    .em-body a { color: ${DARK_LINK} !important; }
    .em-body a.em-btn, .em-body a.cta-btn { color: ${BRAND_INK} !important; }
    .em-body .info-card, .em-body [style*="background-color:${BRAND_TINT}"] { background-color: ${DARK_CARD} !important; }
    .em-body [style*="color:${BRAND_INK}"], .em-body .detail-label { color: ${DARK_TEXT} !important; }
    .em-body .masthead { background: none !important; }
    .em-body .masthead h1 { color: ${DARK_TEXT} !important; }
    .em-body .masthead p, .em-body .masthead .subtitle, .em-body [style*="color:${BRAND_MUTED}"] { color: ${DARK_MUTED} !important; }
    .em-body .divider { border-color: #4a3a48 !important; }
    .em-card-cell { background-color: ${DARK_CARD} !important; border-color: #4a3a48 !important; color: ${DARK_TEXT} !important; }
    .em-footer, .em-footer p, .em-footer a { color: ${DARK_MUTED} !important; }
    .em-rule { border-color: #4a3a48 !important; }
  }
</style>
</head>
<body class="em-page" style="margin:0;padding:0;background-color:#ffffff;" data-email-layout>
<div data-preheader style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;opacity:0;">${textOnly(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-page" style="background-color:#ffffff;">
<tr><td align="center" style="padding:0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-main" style="max-width:600px;width:100%;background-color:#ffffff;">
    <tr>
      <td bgcolor="${BRAND_PINK}" class="em-pad" style="background-color:${BRAND_PINK};background-image:${BRAND_GRADIENT};padding:24px 32px;">
        <span style="font-family:${EMAIL_HEADING_STACK};font-size:28px;line-height:1.1;font-weight:700;letter-spacing:-0.5px;color:${BRAND_INK};">tinerary</span>
      </td>
    </tr>
    <tr>
      <td class="em-pad em-body" style="padding:32px 32px 8px;font-family:${EMAIL_FONT_STACK};font-size:16px;line-height:1.5;color:${BRAND_INK};">
        ${heading ? `<h1 class="em-heading" style="margin:0 0 16px;font-family:${EMAIL_HEADING_STACK};font-size:24px;line-height:1.2;font-weight:700;color:${BRAND_INK};">${textOnly(heading)}</h1>` : ""}
        ${body}
        ${button ? buttonHtml(button) : ""}
        ${secondButton ? buttonHtml(secondButton, true) : ""}
      </td>
    </tr>
    <tr>
      <td class="em-pad em-footer" style="padding:8px 32px 32px;font-family:${EMAIL_FONT_STACK};font-size:16px;line-height:1.5;color:${BRAND_MUTED};">
        <div class="em-rule" style="border-top:2px solid ${LINE};margin:0 0 16px;line-height:0;font-size:0;">&nbsp;</div>
        ${footerNote ? `<p style="margin:0 0 8px;color:${BRAND_MUTED};">${footerNote}</p>` : ""}
        <p style="margin:0;color:${BRAND_MUTED};"><a href="https://www.tinerary.com" style="color:${BRAND_MUTED};">tinerary.com</a></p>
      </td>
    </tr>
  </table>
</td></tr>
</table>
</body>
</html>`

  const text = [
    "tinerary",
    "",
    heading || "",
    heading ? "" : null,
    htmlToText(body),
    button ? `\n${button.label}: ${button.url}` : "",
    secondButton ? `\n${secondButton.label}: ${secondButton.url}` : null,
    "",
    "--",
    footerNote ? htmlToText(footerNote) : null,
    "tinerary.com",
  ]
    .filter((line) => line !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()

  return { html, text }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  mdash: "—",
  ndash: "–",
  middot: "·",
  hellip: "…",
  bull: "•",
  times: "×",
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITIES[code.toLowerCase()] ?? m
  })
}

/** Plain-text version of an email body: links kept as "label (url)". */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*data-preheader[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<img[^>]*>/gi, "")

  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
    const words = label.replace(/<[^>]+>/g, "").trim()
    const url = decodeEntities(href)
    if (!words || decodeEntities(words) === url) return url
    return `${words} (${url})`
  })

  s = s
    .replace(/\r?\n/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/li>/gi, "")
    .replace(/<\/(p|div|h[1-6]|tr|table|ul|ol|blockquote)>/gi, "\n\n")
    .replace(/<(p|div|h[1-6]|tr|table|ul|ol|blockquote|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "")

  return decodeEntities(s)
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
