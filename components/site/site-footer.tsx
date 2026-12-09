import Link from "next/link"

const links = [
  { href: "/browse", label: "Browse" },
  { href: "/auteurs", label: "Auteurs" },
  { href: "/journal", label: "Journal" },
  { href: "/press", label: "Press" },
  { href: "/about", label: "About" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
]

/** Footer for the public pages. Only links that open without an account. */
export function SiteFooter() {
  return (
    <footer className="brand-page border-t-2 border-brand-ink">
      <nav aria-label="Footer" className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-2 gap-y-1 px-4 py-6 text-sm">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 font-semibold lowercase text-brand-muted hover:text-brand-ink hover:underline"
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </footer>
  )
}
