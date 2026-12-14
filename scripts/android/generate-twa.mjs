// Story 106: (re)writes android/ from android/twa-manifest.json with
// Bubblewrap's generator, the same one `bubblewrap init` uses. Icons are read
// from this checkout's public/ (not the live site), so run it after
// make-icons.mjs. Gradle files it writes are committed; the key never is.
//
//   npm i --no-save @bubblewrap/core@1.28.1
//   node scripts/android/generate-twa.mjs
import { createServer } from "node:http"
import { readFileSync, writeFileSync } from "node:fs"
import { join, normalize } from "node:path"
import { TwaGenerator, TwaManifest, ConsoleLog } from "@bubblewrap/core"

const root = join(import.meta.dirname, "..", "..")
const out = join(root, "android")
const json = JSON.parse(readFileSync(join(out, "twa-manifest.json"), "utf8"))

// Serve public/ so icon and manifest urls resolve without the network.
const server = createServer((req, res) => {
  try {
    const file = normalize(join(root, "public", decodeURIComponent(new URL(req.url, "http://x").pathname)))
    if (!file.startsWith(join(root, "public"))) throw new Error("outside public")
    res.writeHead(200, { "content-type": file.endsWith(".json") ? "application/json" : "image/png" }).end(readFileSync(file))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, "127.0.0.1", r))
const local = `http://127.0.0.1:${server.address().port}`
const toLocal = (u) => (u ? u.replace(`https://${json.host}`, local) : u)

const manifest = new TwaManifest({
  ...json,
  iconUrl: toLocal(json.iconUrl),
  maskableIconUrl: toLocal(json.maskableIconUrl),
  webManifestUrl: toLocal(json.webManifestUrl),
  shortcuts: json.shortcuts.map((s) => ({ ...s, chosenIconUrl: toLocal(s.chosenIconUrl) })),
})
const error = manifest.validate()
if (error) throw new Error(error)
await new TwaGenerator().createTwaProject(out, manifest, new ConsoleLog("generate-twa"))
server.closeAllConnections()
server.close()

// The generator writes the url it fetched the web manifest from; put the real one back.
for (const file of [join(out, "app", "build.gradle")]) {
  writeFileSync(file, readFileSync(file, "utf8").replaceAll(local, `https://${json.host}`))
}
console.log("android/ written")
