// Story 106: draws every app icon from app/icon.svg's gradient and "t", so the
// web app, the Android app and the Play listing all use the same mark.
//   node scripts/android/make-icons.mjs            -> public/icons/*
//   node scripts/android/make-icons.mjs <dir>      -> also the 512px Play icon in <dir>
import { chromium } from "playwright"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

const T = "M34 34h60v15H73v47H55V49H34z" // app/icon.svg, on a 128 grid
const svg = ({ rounded, scale }) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="100%" height="100%">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ff6fa5"/><stop offset="1" stop-color="#ff9a4d"/>
  </linearGradient></defs>
  <rect width="128" height="128" rx="${rounded ? 24 : 0}" fill="url(#g)"/>
  <g transform="translate(64 64) scale(${scale}) translate(-64 -65)"><path d="${T}" fill="#1f1420"/></g>
</svg>`

// "any": the rounded tile from app/icon.svg. "maskable": full bleed, with the
// "t" inside the 80% circle Android may crop to. "play": full bleed square
// (Play rounds the corners itself).
const KINDS = {
  any: { rounded: true, scale: 1 },
  maskable: { rounded: false, scale: 0.72 },
  play: { rounded: false, scale: 1 },
}

const out = process.argv[2]
const jobs = [
  ...[48, 72, 96, 128, 144, 152, 192, 256, 384, 512].map((s) => ["any", s, `public/icons/icon-${s}x${s}.png`]),
  ["maskable", 192, "public/icons/icon-maskable-192x192.png"],
  ["maskable", 512, "public/icons/icon-maskable-512x512.png"],
  ["play", 180, "public/icons/apple-touch-icon.png"],
  ...(out ? [["play", 512, join(out, "play-icon-512.png")]] : []),
]

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [kind, size, file] of jobs) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(KINDS[kind])}</body></html>`)
  mkdirSync(join(file, ".."), { recursive: true })
  await page.locator("svg").screenshot({ path: file, omitBackground: kind === "any" })
}
await browser.close()
console.log(`wrote ${jobs.length} icons`)
