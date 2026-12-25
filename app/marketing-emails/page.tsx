import type { Metadata } from "next"
import { isMarketingAnswer, verifyAnswerToken } from "@/lib/marketing-unsubscribe"
import { MarketingAnswerPage } from "@/components/marketing-answer"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "marketing emails · tinerary",
  robots: { index: false, follow: false },
}

/**
 * Where the one-question email's two buttons land (story 115). The page saves
 * the answer as it opens and says what it saved. Opening the address alone
 * saves nothing: mail scanners open every link in an email, both buttons
 * included, and must not answer for anyone.
 */
export default async function MarketingEmailsPage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; t?: string; answer?: string }>
}) {
  const { u, t, answer } = await searchParams
  const valid = verifyAnswerToken(u, t) && isMarketingAnswer(answer)
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col justify-center gap-4 px-6 py-16">
      {valid ? (
        <MarketingAnswerPage userId={u!} token={t!} answer={answer} />
      ) : (
        <>
          <h1 className="text-2xl font-semibold">this link doesn’t work</h1>
          <p className="text-base text-muted-foreground">
            nothing was saved. you can choose in{" "}
            <a href="/settings?section=notifications" className="underline">
              email settings
            </a>
            .
          </p>
        </>
      )}
    </main>
  )
}
