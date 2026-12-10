"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useState, useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useToast } from "@/components/ui/use-toast"
import { Loader2, Grid, List } from "lucide-react"
import { useTheme } from "next-themes"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"

export function AppearanceSettings() {
  const { t } = useTranslation()
  const [isLoading, setIsLoading] = useState(false)
  const { toast } = useToast()
  const { theme, setTheme } = useTheme()
  const { user } = useAuth()

  const [colorTheme, setColorTheme] = useState("lavender")
  const [fontSize, setFontSize] = useState("medium")
  const [layout, setLayout] = useState("grid")

  // Load appearance preferences from database
  useEffect(() => {
    const loadPreferences = async () => {
      if (!user) return

      try {
        const supabase = createClient()
        const { data, error } = await supabase
          .from("user_preferences")
          .select("appearance_preferences")
          .eq("user_id", user.id)
          .single()

        if (error && error.code !== "PGRST116") {
          console.error("Error loading appearance preferences:", error)
          return
        }

        if (data?.appearance_preferences) {
          const prefs = data.appearance_preferences
          if (prefs.colorTheme) setColorTheme(prefs.colorTheme)
          if (prefs.fontSize) setFontSize(prefs.fontSize)
          if (prefs.layout) setLayout(prefs.layout)
          // Theme is handled by next-themes provider
        }
      } catch (error) {
        console.error("Error loading appearance preferences:", error)
      }
    }

    loadPreferences()
  }, [user])

  const handleSave = async () => {
    if (!user) {
      toast({
        title: t("auth.authRequired"),
        description: t("auth.pleaseLogIn"),
        variant: "destructive",
      })
      return
    }

    setIsLoading(true)

    try {
      const supabase = createClient()

      const appearancePreferences = {
        theme: theme || "system",
        colorTheme,
        fontSize,
        layout,
      }

      // Try to update existing preferences
      const { error: updateError } = await supabase
        .from("user_preferences")
        .update({
          appearance_preferences: appearancePreferences,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", user.id)

      // If no rows were updated, insert a new row
      if (updateError && updateError.code === "PGRST116") {
        const { error: insertError } = await supabase
          .from("user_preferences")
          .insert({
            user_id: user.id,
            appearance_preferences: appearancePreferences,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })

        if (insertError) throw insertError
      } else if (updateError) {
        throw updateError
      }

      toast({
        title: t("settings.appearance.preferencesSaved"),
        description: t("settings.appearance.preferencesSavedDesc"),
      })
    } catch (error: any) {
      console.error("Error saving appearance preferences:", error)
      toast({
        title: t("common.error"),
        description: error.message || t("common.error"),
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.appearance.title")}</CardTitle>
        <CardDescription>{t("settings.appearance.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* The light/dark and colour-theme pickers are hidden: the brand has
            one look. Saved choices stay in user_preferences untouched. */}
        <div className="space-y-4">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.appearance.fontSize")}</h3>

          <div className="flex gap-4">
            <Button
              variant={fontSize === "small" ? "default" : "outline"}
              onClick={() => setFontSize("small")}
              className="flex-1"
            >
              {t("settings.appearance.small")}
            </Button>

            <Button
              variant={fontSize === "medium" ? "default" : "outline"}
              onClick={() => setFontSize("medium")}
              className="flex-1"
            >
              {t("settings.appearance.medium")}
            </Button>

            <Button
              variant={fontSize === "large" ? "default" : "outline"}
              onClick={() => setFontSize("large")}
              className="flex-1"
            >
              {t("settings.appearance.large")}
            </Button>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.appearance.homeLayout")}</h3>

          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              aria-pressed={layout === "grid"}
              className={`flex cursor-pointer flex-col items-center gap-2 rounded-[18px] border-2 border-brand-ink p-4 ${
                layout === "grid" ? "bg-brand" : "bg-white hover:bg-brand-tint"
              }`}
              onClick={() => setLayout("grid")}
            >
              <div className="h-16 w-full flex items-center justify-center">
                <Grid className="h-8 w-8" />
              </div>
              <span className="text-sm font-medium">{t("settings.appearance.grid")}</span>
            </button>

            <button
              type="button"
              aria-pressed={layout === "list"}
              className={`flex cursor-pointer flex-col items-center gap-2 rounded-[18px] border-2 border-brand-ink p-4 ${
                layout === "list" ? "bg-brand" : "bg-white hover:bg-brand-tint"
              }`}
              onClick={() => setLayout("list")}
            >
              <div className="h-16 w-full flex items-center justify-center">
                <List className="h-8 w-8" />
              </div>
              <span className="text-sm font-medium">{t("settings.appearance.list")}</span>
            </button>
          </div>
        </div>

        <div className="flex justify-end pt-4">
          <Button onClick={handleSave} disabled={isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("common.saving")}
              </>
            ) : (
              t("settings.appearance.savePreferences")
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
