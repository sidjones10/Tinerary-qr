export default function Loading() {
  return (
    <div className="brand-page flex min-h-dvh flex-col items-center justify-center gap-3" role="status">
      <span
        aria-hidden="true"
        className="h-6 w-6 animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent motion-reduce:animate-none"
      />
      <p className="text-sm font-semibold">loading plans…</p>
    </div>
  )
}
