"use client"

import { useEffect } from "react"
import { I18nextProvider } from "react-i18next"
import i18n, { LANGUAGE_TO_LOCALE } from "@/lib/i18n"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import { chosenTimeZone, setPickedTimeZone } from "@/lib/device-defaults"

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()

  useEffect(() => {
    const loadLanguagePreference = async () => {
      if (!user) {
        // Signed out: dates follow this device again.
        setPickedTimeZone(null)
        return
      }

      try {
        const supabase = createClient()
        const { data, error } = await supabase
          .from("user_preferences")
          .select("language_preferences")
          .eq("user_id", user.id)
          .single()

        if (error) {
          // Silently ignore: PGRST116 = no rows, 42703 = column doesn't exist
          if (error.code !== "PGRST116" && error.code !== "42703") {
            console.error("Error loading language preference:", error)
          }
          // No saved preferences: nothing was picked, so follow the device.
          if (error.code === "PGRST116") setPickedTimeZone(null)
          return
        }

        setPickedTimeZone(chosenTimeZone(data?.language_preferences))

        if (data?.language_preferences?.language) {
          const locale = LANGUAGE_TO_LOCALE[data.language_preferences.language]
          if (locale && locale !== i18n.language) {
            i18n.changeLanguage(locale)
          }
        }
      } catch (error) {
        console.error("Error loading language preference:", error)
      }
    }

    loadLanguagePreference()
  }, [user])

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
}
