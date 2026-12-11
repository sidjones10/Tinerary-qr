"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowLeft, Menu, Shield } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { AdminNavList } from "@/components/admin/admin-nav-list"
import { ADMIN_COPY, currentAdminItem } from "@/lib/admin-nav"

/**
 * Shown on every admin page: says plainly that this is the admin area and
 * which admin page it is, opens the menu on phones, and links back to the site.
 */
export function AdminTopBar() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const current = currentAdminItem(pathname)

  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 lg:px-8 py-2 min-h-[56px] border-b border-[#2c2420]/10 bg-white/85 dark:bg-card/85 backdrop-blur-sm">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="outline" size="icon" className="lg:hidden shrink-0 h-10 w-10" aria-label={ADMIN_COPY.openMenu}>
            <Menu aria-hidden className="h-5 w-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-[min(24rem,92vw)] max-w-[92vw] overflow-y-auto p-[12px]">
          <SheetTitle className="px-3 mb-4 text-base">{ADMIN_COPY.menuTitle}</SheetTitle>
          <SheetDescription className="sr-only">{ADMIN_COPY.area}</SheetDescription>
          <AdminNavList onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#ff9a8b] to-[#ffb88c] px-3 py-1 text-xs font-semibold text-[#2c2420]">
          <Shield aria-hidden className="h-3.5 w-3.5" />
          {ADMIN_COPY.area}
        </span>
        {current && <span className="min-w-0 break-words text-sm font-medium text-[#2c2420] dark:text-foreground">{current.label}</span>}
      </div>

      <Link
        href={ADMIN_COPY.backToSiteHref}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 min-h-[40px] text-sm font-medium text-[#2c2420]/80 dark:text-foreground/80 hover:bg-[#ffb88c]/15 hover:text-[#2c2420]"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" />
        {ADMIN_COPY.backToSite}
      </Link>
    </header>
  )
}
