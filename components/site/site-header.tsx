"use client"

import { useEffect, useId, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Menu, X } from "lucide-react"
import { useAuth } from "@/providers/auth-provider"

/**
 * The one header for the public site. Same links, same order, on every page;
 * the current page is highlighted (and marked aria-current), never removed.
 */
type NavLink = { href: string; label: string; match: string[] }

const links: NavLink[] = [
  // /browse redirects to the guest feed, and trip pages belong to it.
  { href: "/browse", label: "Browse", match: ["/browse", "/discover", "/event"] },
  { href: "/auteurs", label: "Auteurs", match: ["/auteurs"] },
  { href: "/journal", label: "Journal", match: ["/journal"] },
  { href: "/press", label: "Press", match: ["/press"] },
]

const signIn: NavLink = { href: "/auth", label: "Sign in", match: ["/auth"] }
// Someone already signed in gets a way back into the app in the same slot.
const myTrips: NavLink = { href: "/dashboard", label: "My trips", match: ["/dashboard"] }

function isCurrent(pathname: string, match: string[]) {
  return match.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

export function SiteHeader() {
  const pathname = usePathname() ?? "/"
  const { user } = useAuth()
  const navLinks = [...links, user ? myTrips : signIn]
  const [open, setOpen] = useState(false)
  const menuId = useId()

  // Close the mobile menu after navigating, and on Escape.
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const linkClass = (current: boolean) =>
    `inline-flex min-h-[44px] min-w-[44px] items-center rounded-full px-4 text-sm font-semibold lowercase transition-colors ${
      current ? "bg-brand text-brand-ink" : "text-brand-ink hover:bg-brand-tint"
    }`

  return (
    <header className="brand-page sticky top-0 z-40 border-b-2 border-brand-ink">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2">
        <Link
          href="/"
          aria-current={pathname === "/" ? "page" : undefined}
          className="inline-flex min-h-[44px] items-center rounded-full px-2"
        >
          <span className="brand-wordmark text-2xl">Tinerary</span>
        </Link>

        {/* Desktop: every destination as a labelled link. */}
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {navLinks.map((link) => {
            const current = isCurrent(pathname, link.match)
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={current ? "page" : undefined}
                className={linkClass(current)}
              >
                {link.label}
              </Link>
            )
          })}
        </nav>

        {/* Mobile: a labelled menu button (text, not just an icon). */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((value) => !value)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border-2 border-brand-ink px-4 text-sm font-semibold lowercase md:hidden"
        >
          {open ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
          {open ? "Close" : "Menu"}
        </button>
      </div>

      <nav
        id={menuId}
        aria-label="Main"
        hidden={!open}
        className="border-t-2 border-brand-ink bg-white px-4 py-3 md:hidden"
      >
        <ul className="flex flex-col gap-1">
          {navLinks.map((link) => {
            const current = isCurrent(pathname, link.match)
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={current ? "page" : undefined}
                  className={`${linkClass(current)} w-full`}
                >
                  {link.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </header>
  )
}
