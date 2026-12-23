"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  CalendarDays,
  Activity,
  ArrowLeft,
  BarChart3,
  BellRing,
  Clock,
  FileStack,
  FileText,
  Flag,
  LayoutDashboard,
  Link2,
  LogOut,
  Mail,
  Map,
  PenLine,
  House,
  ListPlus,
  ScrollText,
  Send,
  Settings,
  Shield,
  Star,
  Store,
  Ticket,
  TrendingUp,
  Users,
  UserX,
  Vote,
  Webhook,
  type LucideIcon,
} from "lucide-react"
import { ADMIN_COPY, ADMIN_NAV, isCurrentAdminItem, type AdminIcon } from "@/lib/admin-nav"
import { createClient } from "@/lib/supabase/client"

const ICONS: Record<AdminIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  growth: TrendingUp,
  "weekly-report": CalendarDays,
  analytics: BarChart3,
  users: Users,
  waitlist: ListPlus,
  "user-reports": UserX,
  tickets: Ticket,
  businesses: Store,
  referrals: Link2,
  trips: Map,
  reports: Flag,
  moderation: Shield,
  reviews: Star,
  "site-copy": PenLine,
  homepage: House,
  polls: Vote,
  email: Send,
  "email-preview": Mail,
  notifications: BellRing,
  "audit-log": ScrollText,
  errors: FileText,
  "system-health": Activity,
  "cron-jobs": Clock,
  webhooks: Webhook,
  "all-pages": FileStack,
  settings: Settings,
}

/**
 * Every admin page under its heading, then the way back to the site.
 * Used as is by the desktop sidebar and the phone menu, so it must never
 * carry a class that hides it at some width.
 */
export function AdminNavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()
  const router = useRouter()

  const handleSignOut = async () => {
    const supabase = createClient()
    await supabase.auth.signOut()
    onNavigate?.()
    router.push("/")
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={ADMIN_COPY.menuTitle} className="flex flex-col gap-4">
        {ADMIN_NAV.map((group) => (
          <div key={group.heading}>
            <h2 className="px-[10px] mb-1 text-xs font-semibold text-[#2c2420]/50 dark:text-foreground/50">{group.heading}</h2>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = ICONS[item.key]
                const active = isCurrentAdminItem(pathname, item)
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-[10px] px-[10px] py-2 min-h-[40px] rounded-xl text-sm font-medium transition-colors ${
                        active
                          ? "bg-[#2c2420] text-white shadow-sm"
                          : "text-[#2c2420]/70 dark:text-foreground/70 hover:text-[#2c2420] hover:bg-[#ffb88c]/10"
                      }`}
                    >
                      <Icon aria-hidden className={`h-4 w-4 shrink-0 ${active ? "text-[#ffb88c]" : ""}`} />
                      <span className="min-w-0 break-words">{item.label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-[#2c2420]/10 pt-3 space-y-0.5">
        <Link
          href={ADMIN_COPY.backToSiteHref}
          onClick={onNavigate}
          className="flex items-center gap-[10px] px-[10px] py-2 min-h-[40px] rounded-xl text-sm font-medium text-[#2c2420]/70 dark:text-foreground/70 hover:text-[#2c2420] hover:bg-[#ffb88c]/10"
        >
          <ArrowLeft aria-hidden className="h-4 w-4 shrink-0" />
          {ADMIN_COPY.backToSite}
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          className="flex items-center gap-[10px] px-[10px] py-2 min-h-[40px] rounded-xl text-sm font-medium text-[#2c2420]/70 dark:text-foreground/70 hover:text-red-600 hover:bg-red-50 w-full text-left"
        >
          <LogOut aria-hidden className="h-4 w-4 shrink-0" />
          {ADMIN_COPY.signOut}
        </button>
      </div>
    </div>
  )
}
