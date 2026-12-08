import Link from "next/link"

const links = [
  { href: "/browse", label: "Browse" },
  { href: "/auteurs", label: "Auteurs" },
  { href: "/journal", label: "Journal" },
  { href: "/press", label: "Press" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
]

/** Footer for the public pages. Only links that open without an account. */
export function SiteFooter() {
  return (
    <footer className="border-t border-neutral-200 bg-white text-neutral-700">
      <nav aria-label="Footer" className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-2 gap-y-1 px-4 py-6 text-sm">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 hover:text-neutral-950 hover:underline"
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </footer>
  )
}
