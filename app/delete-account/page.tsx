import type { Metadata } from "next"
import Link from "next/link"
import { AppHeader } from "@/components/app-header"
import { DELETE_PAGE } from "@/lib/android-app"

export const metadata: Metadata = {
  title: "delete your account · tinerary",
  description: DELETE_PAGE.intro,
}

const SETTINGS = "/settings?section=account"

/**
 * Story 106: the public page Google Play requires for account deletion. It
 * works signed out, and it says what lib/account-deletion.ts actually does.
 */
export default function DeleteAccountPage() {
  return (
    <div className="brand-page min-h-screen !bg-[var(--brand-tint)]">
      <AppHeader />
      <main className="container mx-auto max-w-2xl px-4 py-8 lowercase [overflow-wrap:anywhere]">
        <div className="brand-card-flat max-w-none space-y-6 p-5 md:p-8">
          <div className="space-y-2">
            <h1 className="brand-heading brand-text-title">{DELETE_PAGE.title}</h1>
            <p>{DELETE_PAGE.intro}</p>
          </div>

          <section className="space-y-3">
            <h2 className="brand-heading brand-text-heading">how to delete it</h2>
            <ol className="list-decimal space-y-2 pl-5">
              {DELETE_PAGE.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p>
              <Link href={`/auth?redirectTo=${encodeURIComponent(SETTINGS)}`} className="underline underline-offset-4">
                sign in and go to account settings
              </Link>
            </p>
            <p>{DELETE_PAGE.noAccess}</p>
          </section>

          <section className="space-y-3">
            <h2 className="brand-heading brand-text-heading">when</h2>
            <p>{DELETE_PAGE.when}</p>
          </section>

          <section className="space-y-3">
            <h2 className="brand-heading brand-text-heading">what&rsquo;s deleted</h2>
            <ul className="list-disc space-y-1 pl-5">
              {DELETE_PAGE.deleted.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="brand-heading brand-text-heading">what we keep</h2>
            <ul className="list-disc space-y-1 pl-5">
              {DELETE_PAGE.kept.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  )
}
