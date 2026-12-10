import type { ReactNode } from "react"
import { AppHeader } from "@/components/app-header"

/** Brand shell for the tickets page: surface, ink text, lowercase copy. */
export default function TicketsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="brand-page min-h-screen lowercase">
      <AppHeader />
      {children}
    </div>
  )
}
