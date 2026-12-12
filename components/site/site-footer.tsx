import Link from "next/link"
import { footerLinks } from "@/lib/homepage"

const linkClass =
  "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3 font-semibold lowercase text-brand-muted hover:text-brand-ink hover:underline"

/**
 * Footer for the public pages. Only links that open without an account.
 * auteurs, journal and press are left out until they have real content
 * (story 98); their pages still open by address.
 */
export function SiteFooter() {
  return (
    <footer className="brand-page border-t-2 border-brand-ink">
      <nav aria-label="Footer" className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-2 gap-y-1 px-4 py-6 text-sm">
        {footerLinks().map((link) =>
          link.external ? (
            <a
              key={link.href}
              href={link.href}
              className={linkClass}
              {...(link.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            >
              {link.label}
            </a>
          ) : (
            <Link key={link.href} href={link.href} className={linkClass}>
              {link.label}
            </Link>
          ),
        )}
      </nav>
    </footer>
  )
}
