"use client"

import { useState, useEffect, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { ProtectedRoute } from "@/components/protected-route"
import { SettingsNav } from "@/components/settings-nav"
import { ProfileSettings } from "@/components/profile-settings"
import { AccountSettings } from "@/components/account-settings"
import { NotificationSettings } from "@/components/notification-settings"
import { AppearanceSettings } from "@/components/appearance-settings"
import { PrivacySettings } from "@/components/privacy-settings"
import { LanguageSettings } from "@/components/language-settings"
import { HelpSupportSettings } from "@/components/help-support-settings"
import { BusinessSettings } from "@/components/business-settings"
import { OpenOnSettings } from "@/components/open-on"
import { PHASE_2_ENABLED } from "@/lib/phase2"
import { AppHeader } from "@/components/app-header"
import { ArrowLeft, Loader2 } from "lucide-react"
import Link from "next/link"
import { useTranslation } from "react-i18next"

function SettingsContent() {
  const searchParams = useSearchParams()
  const sectionParam = searchParams.get("section")
  const [activeSection, setActiveSection] = useState(sectionParam || "profile")

  // Update active section when URL param changes
  useEffect(() => {
    if (sectionParam) {
      setActiveSection(sectionParam)
    }
  }, [sectionParam])

  return (
    <div className="grid gap-8 md:grid-cols-[250px_minmax(0,1fr)] [&>*]:min-w-0">
      <SettingsNav activeSection={activeSection} setActiveSection={setActiveSection} />

      <div>
        {activeSection === "profile" && <ProfileSettings />}
        {activeSection === "account" && <AccountSettings />}
        {activeSection === "notifications" && <NotificationSettings />}
        {activeSection === "appearance" && <AppearanceSettings />}
        {activeSection === "open-on" && <OpenOnSettings />}
        {activeSection === "privacy" && <PrivacySettings />}
        {activeSection === "language" && <LanguageSettings />}
        {activeSection === "help" && <HelpSupportSettings />}
        {PHASE_2_ENABLED && activeSection === "business" && <BusinessSettings />}
      </div>
    </div>
  )
}

function SettingsLoading() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-8 w-8 animate-spin text-brand-ink" aria-label="loading" />
    </div>
  )
}

function SettingsTitle() {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-4 mb-6">
      <Link
        href="/"
        className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline"
      >
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
        back
      </Link>
      <h1 className="brand-heading brand-text-title">{t("settings.title")}</h1>
    </div>
  )
}

export default function SettingsPage() {
  return (
    <ProtectedRoute>
      <div className="brand-page min-h-screen lowercase">
        <AppHeader />
        <div className="container px-4 py-6 md:py-10">
          <SettingsTitle />
          <Suspense fallback={<SettingsLoading />}>
            <SettingsContent />
          </Suspense>
        </div>
      </div>
    </ProtectedRoute>
  )
}
