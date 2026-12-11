import { defineConfig } from "@playwright/test"

/**
 * Browser tests. They run the production build against a stand-in for
 * Supabase (e2e/mock-supabase.mjs), so nothing here touches real data.
 *
 *   npm run test:e2e
 */
const PORT = Number(process.env.E2E_PORT || 3100)
const MOCK_PORT = Number(process.env.MOCK_SUPABASE_PORT || 54399)
const BASE = `http://localhost:${PORT}`
const MOCK = `http://127.0.0.1:${MOCK_PORT}`

export default defineConfig({
  testDir: "e2e",
  // One stand-in backend, so one test at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  reporter: [["list"]],
  use: {
    baseURL: BASE,
    locale: "en-US",
    // The site only lets the browser talk to *.supabase.co; the stand-in is on localhost.
    bypassCSP: true,
    trace: "off",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 375, height: 800 } } },
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
  ],
  webServer: [
    { command: "node e2e/mock-supabase.mjs", url: `${MOCK}/__control`, reuseExistingServer: true },
    {
      command: `npm run build && npx next start -p ${PORT}`,
      url: `${BASE}/start`,
      timeout: 600_000,
      reuseExistingServer: true,
      env: {
        // The server runs in UTC, as it does in production.
        TZ: "UTC",
        NEXT_PUBLIC_SUPABASE_URL: MOCK,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        // Emails go to the stand-in, which keeps them for the tests to read.
        RESEND_API_KEY: "re_test",
        RESEND_BASE_URL: MOCK,
        NEXT_PUBLIC_APP_URL: BASE,
        CRON_SECRET: "cron-secret",
      },
    },
  ],
})
