"use client"

import { Shield } from "lucide-react"
import { AdminNavList } from "@/components/admin/admin-nav-list"
import { ADMIN_COPY } from "@/lib/admin-nav"

/** The admin menu on desktop. On phones the same list opens from the bar's menu button. */
export function AdminSidebar() {
  return (
    <aside className="hidden lg:flex flex-col w-[256px] shrink-0 sticky top-0 h-screen overflow-y-auto bg-white/60 dark:bg-card/60 backdrop-blur-sm border-r border-[#2c2420]/5 p-4">
      <div className="flex items-center gap-2 px-3 mb-6">
        <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-[#ffb88c] to-[#ff9a8b] flex items-center justify-center">
          <Shield aria-hidden className="h-5 w-5 text-white" />
        </div>
        <div>
          <span className="font-bold text-[#2c2420] dark:text-foreground">tinerary</span>
          <span className="text-xs text-[#2c2420]/60 dark:text-foreground/60 block -mt-0.5">{ADMIN_COPY.area}</span>
        </div>
      </div>
      <AdminNavList />
    </aside>
  )
}
