import { AppHeader } from "@/components/app-header"
import { NotMeButton } from "./not-me-button"

export const metadata = { title: "sign out everywhere · tinerary", robots: { index: false } }

/**
 * Story 45: where "that wasn't me, sign out everywhere" in a sign-in email
 * lands. Nothing happens until the person presses the button (method: "POST"
 * in NotMeButton), so a mail scanner opening the link can't lock anyone out.
 */
export default async function NotMePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase !bg-[var(--brand-tint)]">
      <AppHeader />
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="brand-card w-full max-w-md rounded-xl bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-semibold">that wasn&rsquo;t you?</h1>
          <p className="mt-3 text-base">
            press the button to sign out everywhere. every device signed in to your account is signed out, your old
            password stops working, and we email you a link to pick a new one.
          </p>
          <NotMeButton token={token ?? ""} />
        </div>
      </main>
    </div>
  )
}
