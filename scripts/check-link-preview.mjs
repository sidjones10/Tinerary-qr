#!/usr/bin/env node
/**
 * Fetches a trip page the way a link-preview crawler does (one request, no
 * JavaScript, no cookies) and checks that the first HTML already carries the
 * preview tags and the trip itself as real text.
 *
 *   node scripts/check-link-preview.mjs https://www.tinerary.com/p/nyc "NYC" ["a stop title"]
 *
 * Exits 1 with the list of what is missing.
 */
const [url, title, stop] = process.argv.slice(2)
if (!url || !title) {
  console.error('usage: node scripts/check-link-preview.mjs <url> "<trip title>" ["<a stop title>"]')
  process.exit(2)
}

const response = await fetch(url, { headers: { "user-agent": "curl/8.5.0", accept: "*/*" }, redirect: "follow" })
const html = await response.text()
const head = html.slice(0, Math.max(0, html.indexOf("</head>")))
const body = html.slice(html.indexOf("<body"))
// Text a reader would see: no scripts (the hydration payload repeats the data), no tags.
const visible = body
  .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
  .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&")
  .replace(/&#x27;|&#39;/g, "'")
  .replace(/\s+/g, " ")

const tag = (attr, name) => {
  const match = new RegExp(`<meta[^>]+${attr}="${name}"[^>]+content="([^"]*)"`, "i").exec(head)
  return match ? match[1].replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'") : null
}
const has = (text) => visible.toLowerCase().includes(text.toLowerCase())

const checks = [
  ["status is 200", response.status === 200],
  ["<title> in <head> has the trip title", /<title>[^<]*<\/title>/i.test(head) && head.toLowerCase().includes(title.toLowerCase())],
  ["og:title in <head> is the trip title", tag("property", "og:title")?.toLowerCase() === title.toLowerCase()],
  ["og:description in <head>", !!tag("property", "og:description")],
  ["og:image in <head>", !!tag("property", "og:image")],
  ["twitter:card in <head>", !!tag("name", "twitter:card")],
  ["twitter:title in <head>", !!tag("name", "twitter:title")],
  ["twitter:image in <head>", !!tag("name", "twitter:image")],
  ["trip title is real text in the body", has(title)],
  ["body is not the loading shell", !has("loading the plan")],
]
if (stop) checks.push([`stop "${stop}" is real text in the body`, has(stop)])

const failed = checks.filter(([, ok]) => !ok)
for (const [name, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${name}`)
console.log(`og:description: ${tag("property", "og:description") ?? "(none)"}`)
console.log(`og:image: ${tag("property", "og:image") ?? "(none)"}`)
process.exit(failed.length ? 1 : 0)
