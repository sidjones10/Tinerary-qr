import Link from "next/link"

/** Back arrow link used on steps 2 and 3. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-[44px] items-center gap-1.5 pr-3 text-[15px] font-semibold no-underline">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      {children}
    </Link>
  )
}

/** Wordmark, shown beside the step count from tablet width up. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`brand-wordmark inline-flex min-h-[44px] items-center text-2xl no-underline ${className}`} aria-label="Tinerary home">
      tinerary
    </Link>
  )
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent"
      style={{ width: size, height: size }}
    />
  )
}
