"use client"

import Link from "next/link"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/providers/auth-provider"
import { User, Shield, Bell, Palette, Lock, Globe, HelpCircle, LogOut, ExternalLink, Briefcase, LockKeyhole, DoorOpen } from "lucide-react"
import { PHASE_2_ENABLED } from "@/lib/phase2"
import { Button } from "@/components/ui/button"
import { settingsCard } from "@/lib/profile-form"

interface SettingsNavProps {
  activeSection: string
  setActiveSection: (section: string) => void
}

export function SettingsNav({ activeSection, setActiveSection }: SettingsNavProps) {
  const { t } = useTranslation()
  const { user, signOut } = useAuth()
  const card = settingsCard(user)

  const navItems = [
    { id: "profile", label: t("settings.nav.editProfile"), icon: <User className="w-4 h-4" /> },
    { id: "account", label: t("settings.nav.account"), icon: <Shield className="w-4 h-4" /> },
    { id: "notifications", label: t("settings.nav.notifications"), icon: <Bell className="w-4 h-4" /> },
    { id: "appearance", label: t("settings.nav.appearance"), icon: <Palette className="w-4 h-4" /> },
    { id: "open-on", label: "open on", icon: <DoorOpen className="w-4 h-4" /> },
    { id: "privacy", label: t("settings.nav.privacy"), icon: <Lock className="w-4 h-4" /> },
    { id: "language", label: t("settings.nav.languageRegion"), icon: <Globe className="w-4 h-4" /> },
    { id: "help", label: t("settings.nav.helpSupport"), icon: <HelpCircle className="w-4 h-4" /> },
    { id: "business", label: "business", icon: <Briefcase className="w-4 h-4" />, phase2: true },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-center text-center mb-6">
        <div className="bg-brand mb-4 h-24 w-24 overflow-hidden rounded-full border-2 border-brand-ink">
          {user?.user_metadata?.avatar_url ? (
            <img
              src={user.user_metadata.avatar_url || "/placeholder.svg"}
              alt="Profile"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-brand-ink">
              <User size={32} aria-hidden="true" />
            </div>
          )}
        </div>
        <div>
          <p className="font-medium normal-case">{card.name}</p>
          {card.handle && <p className="text-sm normal-case text-muted-foreground">{card.handle}</p>}
        </div>
        <Button variant="outline" size="sm" className="mt-2 gap-1" asChild>
          <Link href="/profile">
            {t("nav.viewProfile")}
            <ExternalLink className="w-3 h-3" />
          </Link>
        </Button>
      </div>

      <nav className="space-y-1">
        {navItems.filter((item) => !item.phase2 || PHASE_2_ENABLED).map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveSection(item.id)}
            aria-current={activeSection === item.id ? "page" : undefined}
            className={`flex min-h-[44px] w-full items-center gap-3 rounded-full px-4 py-2 text-sm lowercase transition-colors ${
              activeSection === item.id
                ? "bg-brand font-bold text-brand-ink"
                : "font-medium text-brand-ink hover:bg-brand-tint"
            }`}
          >
            {item.icon}
            <span className="flex-1 text-left">{item.label}</span>
            {item.phase2 && !PHASE_2_ENABLED && (
              <LockKeyhole className="w-3.5 h-3.5 text-muted-foreground/50" />
            )}
          </button>
        ))}
      </nav>

      {/* Story 104: settings links to the same two pages as sign-up. */}
      <p className="flex gap-4 px-4 text-sm">
        <Link href="/terms" className="inline-flex min-h-[44px] items-center font-semibold text-brand-ink underline underline-offset-4">
          terms
        </Link>
        <Link href="/privacy" className="inline-flex min-h-[44px] items-center font-semibold text-brand-ink underline underline-offset-4">
          privacy policy
        </Link>
      </p>

      <div className="pt-6 border-t">
        <Button
          variant="ghost"
          className="w-full justify-start text-brand-ink hover:bg-brand-tint"
          onClick={() => signOut()}
        >
          <LogOut className="mr-2 h-4 w-4" />
          {t("settings.nav.logOut")}
        </Button>
      </div>
    </div>
  )
}
