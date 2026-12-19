/**
 * Story 106: tinerary as an installable web app and an Android app on Play.
 *
 * Checks the web app manifest and its icons, the service worker's offline
 * behaviour (run for real in a sandbox), the Digital Asset Links file, and the
 * Trusted Web Activity project that wraps www.tinerary.com.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import vm from "node:vm"
import { describe, expect, it } from "vitest"
import {
  ANDROID_PACKAGE,
  APP_HOST,
  ANDROID_CERT_FINGERPRINTS,
  assetLinks,
} from "@/lib/android-app"
import { GET as assetLinksRoute } from "@/app/.well-known/assetlinks.json/route"
import { OFFLINE_LINE, DELETE_PAGE } from "@/lib/android-app"

const root = join(__dirname, "..")
const read = (p: string) => readFileSync(join(root, p), "utf8")
const manifest = JSON.parse(read("public/manifest.json"))

/** "WxH" from a PNG's header. */
function pngSize(file: string): string {
  const b = readFileSync(file)
  expect(b.subarray(1, 4).toString(), file).toBe("PNG")
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`
}

describe("web app manifest", () => {
  it("has a lowercase name, short name, start url and the brand colours", () => {
    expect(manifest.name).toBe("tinerary")
    expect(manifest.short_name).toBe("tinerary")
    expect(manifest.start_url).toBe("/")
    expect(manifest.scope).toBe("/")
    expect(manifest.display).toBe("standalone")
    expect(manifest.theme_color).toBe("#ff6fa5")
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/)
    expect(manifest.description).toBe(manifest.description.toLowerCase())
  })

  it("lists icons at every size Android and Chrome ask for, plus maskable ones", () => {
    const any = manifest.icons.filter((i: { purpose?: string }) => (i.purpose ?? "any") === "any").map((i: { sizes: string }) => i.sizes)
    const maskable = manifest.icons.filter((i: { purpose?: string }) => i.purpose === "maskable").map((i: { sizes: string }) => i.sizes)
    for (const s of [48, 72, 96, 128, 144, 192, 256, 384, 512]) expect(any).toContain(`${s}x${s}`)
    expect(maskable).toEqual(expect.arrayContaining(["192x192", "512x512"]))
  })

  it("points only at files that exist, at the size it claims", () => {
    const images = [
      ...manifest.icons,
      ...(manifest.screenshots ?? []),
      ...(manifest.shortcuts ?? []).flatMap((s: { icons?: unknown[] }) => s.icons ?? []),
    ] as { src: string; sizes: string }[]
    for (const img of images) {
      const file = join(root, "public", img.src)
      expect(existsSync(file), img.src).toBe(true)
      expect(pngSize(file), img.src).toBe(img.sizes)
    }
  })

  it("keeps shortcut names lowercase", () => {
    for (const s of manifest.shortcuts ?? []) {
      for (const word of [s.name, s.short_name, s.description]) expect(word).toBe(word.toLowerCase())
    }
  })
})

describe("offline page", () => {
  it("says the one line from the story", () => {
    expect(OFFLINE_LINE).toBe("you're offline. your plans will be here when you're back.")
    expect(read("app/offline/page.tsx")).toContain("OFFLINE_LINE")
  })
})

/** Runs public/sw.js in a sandbox with a fake cache and network. */
function loadWorker({ online }: { online: boolean }) {
  const store = new Map<string, Response>()
  const listeners: Record<string, ((e: unknown) => void)[]> = {}
  const cache = {
    put: async (req: Request | string, res: Response) => void store.set(typeof req === "string" ? req : req.url, res),
    addAll: async (urls: string[]) => urls.forEach((u) => store.set(new URL(u, ORIGIN).href, new Response(`cached ${u}`))),
    match: async (req: Request | string) => store.get(typeof req === "string" ? new URL(req, ORIGIN).href : req.url),
  }
  const caches = {
    open: async () => cache,
    keys: async () => ["tinerary"],
    delete: async () => true,
    match: async (req: Request | string) => cache.match(req),
  }
  const fetchImpl = async (req: Request | string) => {
    if (!online) throw new TypeError("offline")
    const url = typeof req === "string" ? req : req.url
    return new Response(`network ${url}`)
  }
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] ??= []).push(fn),
    skipWaiting: () => undefined,
    clients: { claim: () => undefined },
    registration: {},
  }
  vm.runInNewContext(read("public/sw.js"), { self, caches, fetch: fetchImpl, URL, Request, Response, Promise, console })
  return {
    store,
    async install() {
      const waits: Promise<unknown>[] = []
      listeners.install.forEach((fn) => fn({ waitUntil: (p: Promise<unknown>) => waits.push(p) }))
      await Promise.all(waits)
    },
    async request(path: string, mode: RequestMode | "navigate" = "cors") {
      const request = { url: new URL(path, ORIGIN).href, method: "GET", mode }
      let answer: Promise<Response> | undefined
      const waits: Promise<unknown>[] = []
      listeners.fetch.forEach((fn) =>
        fn({ request, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => waits.push(p) }),
      )
      const res = answer ? await answer : undefined
      await Promise.all(waits)
      await new Promise((r) => setTimeout(r, 0))
      return res ? await res.text() : "passed to the browser"
    },
  }
}
const ORIGIN = "https://www.tinerary.com"

describe("service worker", () => {
  it("shows the offline page when a page can't load", async () => {
    const sw = loadWorker({ online: false })
    await sw.install()
    expect(await sw.request("/p/abc", "navigate")).toBe("cached /offline")
  })

  it("never stores signed-in pages or api answers, so nothing lingers after sign out", async () => {
    const sw = loadWorker({ online: true })
    await sw.install()
    const before = new Set(sw.store.keys())
    expect(await sw.request("/settings?section=account", "navigate")).toContain("network")
    expect(await sw.request("/p/abc", "navigate")).toContain("network")
    await sw.request("/api/me")
    await sw.request("/auth/confirm?token_hash=x", "navigate")
    expect([...sw.store.keys()].filter((k) => !before.has(k))).toEqual([])
  })

  it("keeps built files for next time", async () => {
    const sw = loadWorker({ online: true })
    await sw.install()
    await sw.request("/_next/static/chunks/app.js")
    expect(sw.store.has(`${ORIGIN}/_next/static/chunks/app.js`)).toBe(true)
  })
})

describe("digital asset links", () => {
  it("names com.tinerary.app and well-formed sha-256 fingerprints", () => {
    expect(ANDROID_PACKAGE).toBe("com.tinerary.app")
    const [statement] = assetLinks()
    expect(statement.relation).toEqual(["delegate_permission/common.handle_all_urls"])
    expect(statement.target).toMatchObject({ namespace: "android_app", package_name: "com.tinerary.app" })
    for (const fp of ANDROID_CERT_FINGERPRINTS) expect(fp).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
  })

  it("is served as json at /.well-known/assetlinks.json and nothing in public/ shadows it", async () => {
    const res = await assetLinksRoute()
    expect(res.headers.get("content-type")).toContain("application/json")
    expect(await res.json()).toEqual(assetLinks())
    expect(existsSync(join(root, "public/.well-known/assetlinks.json"))).toBe(false)
  })

  it("adds fingerprints from ANDROID_CERT_SHA256 without a code change", async () => {
    const extra = Array.from({ length: 32 }, () => "AB").join(":")
    const [statement] = assetLinks(`${extra}, not-a-fingerprint`)
    expect(statement.target.sha256_cert_fingerprints).toContain(extra)
    expect(statement.target.sha256_cert_fingerprints).not.toContain("not-a-fingerprint")
  })
})

describe("android app", () => {
  const twa = JSON.parse(read("android/twa-manifest.json"))
  const androidManifest = read("android/app/src/main/AndroidManifest.xml")
  const gradle = read("android/app/build.gradle")

  it("opens www.tinerary.com, the host every link and sign-in email uses", () => {
    expect(APP_HOST).toBe("www.tinerary.com")
    expect(twa.host).toBe(APP_HOST)
    // Emailed links (sign-in included) default to this host; NEXT_PUBLIC_APP_URL can only override it.
    expect(read("lib/email/links.ts")).toContain(`"https://${APP_HOST}"`)
    expect(twa.packageId).toBe(ANDROID_PACKAGE)
    expect(twa.display).toBe("standalone")
  })

  it("claims every tinerary.com link, so /p/ links and emailed sign-in links open in the app", () => {
    expect(androidManifest).toMatch(/android:autoVerify="true"/)
    expect(androidManifest).toMatch(/<intent-filter android:autoVerify="true">[\s\S]*?android:scheme="https"\s+android:host="@string\/hostName"/)
    expect(gradle).toContain("hostName: 'www.tinerary.com'")
    expect(androidManifest).not.toMatch(/android:path(Prefix|Pattern)=/)
  })

  it("targets android 16 and keeps the signing key out of the repo", () => {
    expect(gradle).toMatch(/targetSdkVersion 36/)
    expect(gradle).toMatch(/applicationId "com\.tinerary\.app"/)
    const ignore = read(".gitignore")
    expect(ignore).toMatch(/\*\.keystore/)
    expect(ignore).toMatch(/\*\.jks/)
  })
})

describe("/delete-account", () => {
  it("names the app and developer, the steps, what goes, what stays and when", () => {
    const text = [DELETE_PAGE.title, DELETE_PAGE.intro, DELETE_PAGE.noAccess, ...DELETE_PAGE.steps, ...DELETE_PAGE.deleted, ...DELETE_PAGE.kept, DELETE_PAGE.when].join(" ")
    expect(text).toMatch(/tinerary llc/)
    expect(text).toMatch(/settings/)
    expect(text).toMatch(/delete my account/)
    expect(text).toMatch(/30 days/)
    expect(text).toBe(text.toLowerCase())
    expect(read("app/delete-account/page.tsx")).toContain("DELETE_PAGE")
  })
})
