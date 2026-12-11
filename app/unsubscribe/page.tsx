import Link from "next/link"
import type { Metadata } from "next"
import { createServiceRoleClient } from "@/utils/supabase/server"
import { unsubscribeFromMarketing, verifyUnsubscribeToken } from "@/lib/marketing-unsubscribe"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "unsubscribe · tinerary",
  robots: { index: false, follow: false },
}

/**
 * The footer link on every marketing email (story 47). Opening it turns
 * marketing emails off: one click, no sign-in, no button to find.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; t?: string }>
}) {
  const { u, t } = await searchParams
  const valid = verifyUnsubscribeToken(u, t)
  const done = valid ? await unsubscribeFromMarketing(createServiceRoleClient(), u!) : false

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col justify-center gap-4 px-6 py-16">
      {done ? (
        <>
          <h1 className="text-2xl font-semibold">you're unsubscribed</h1>
          <p className="text-base text-muted-foreground">
            you won't get marketing emails from tinerary any more. you'll still get emails about plans
            you're on and about your account.
          </p>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-semibold">
            {valid ? "that didn't work" : "this unsubscribe link doesn't work"}
          </h1>
          <p className="text-base text-muted-foreground">
            {valid
              ? "try the link again in a minute, or turn marketing emails off in settings."
              : "you can turn marketing emails off in settings."}
          </p>
        </>
      )}
      <Link href="/settings?section=notifications" className="text-base underline">
        email settings
      </Link>
    </main>
  )
}
