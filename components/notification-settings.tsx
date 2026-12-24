"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { useState, useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useToast } from "@/components/ui/use-toast"
import { Loader2, Lock } from "lucide-react"
import { useAuth } from "@/providers/auth-provider"
import { createClient } from "@/lib/supabase/client"
import { LEGAL_VERSION } from "@/lib/legal/meta"
import { usePushNotifications } from "@/hooks/use-push-notifications"

export function NotificationSettings() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(false)
  const { toast } = useToast()
  const {
    isSupported: pushSupported,
    isSubscribed: pushSubscribed,
    permission: pushPermission,
    loading: pushLoading,
    subscribe: subscribePush,
    unsubscribe: unsubscribePush,
  } = usePushNotifications()

  // In-app / push notification preferences (stored in user_preferences)
  const [notifications, setNotifications] = useState({
    push: true,
    email: true,
    sms: true,
    tripReminders: true,
    itineraryChanges: true,
    likesComments: true,
    // Story 44: the only activity emails. Both on until switched off.
    dailyDigest: true,
    commentReplies: true,
  })

  // Story 115: the one saved answer. Null until loaded; "not asked" shows neither button picked.
  const [marketingChoice, setMarketingChoice] = useState<"yes" | "no" | "not asked" | null>(null)
  const [savedChoice, setSavedChoice] = useState<typeof marketingChoice>(null)

  useEffect(() => {
    const loadPreferences = async () => {
      if (!user) return

      try {
        const supabase = createClient()

        // Load notification preferences from user_preferences
        const { data: prefs, error: prefsError } = await supabase
          .from("user_preferences")
          .select("notification_preferences")
          .eq("user_id", user.id)
          .single()

        if (prefsError && prefsError.code !== "PGRST116") {
          console.error("Error loading preferences:", prefsError)
        }

        if (prefs?.notification_preferences) {
          setNotifications((prev) => ({
            ...prev,
            ...prefs.notification_preferences,
          }))
        }

        const { data: choice, error: choiceError } = await supabase.rpc("my_marketing_choice")
        if (choiceError) console.error("Error loading marketing choice:", choiceError)
        else if (choice) {
          setMarketingChoice(choice)
          setSavedChoice(choice)
        }
      } catch (error) {
        console.error("Error loading preferences:", error)
      }
    }

    loadPreferences()
  }, [user])

  const handleToggle = (key: keyof typeof notifications) => {
    setNotifications((prev) => ({
      ...prev,
      [key]: !prev[key],
    }))
  }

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

      // 1. Save in-app notification preferences to user_preferences (upsert to handle missing rows)
      const { data: savedPrefs, error: upsertError } = await supabase
        .from("user_preferences")
        .upsert(
          {
            user_id: user.id,
            notification_preferences: notifications,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        )
        .select("notification_preferences")
        .single()

      if (upsertError) throw upsertError
      if (!savedPrefs) throw new Error("Failed to save notification preferences")

      // 2. The marketing answer, only when they changed it: saving other
      // switches must not record a "no" nobody gave. The database keeps the record.
      if (marketingChoice !== savedChoice) {
        const { error: choiceError } = await supabase.rpc("set_my_marketing_choice", {
          p_choice: marketingChoice,
          p_version: LEGAL_VERSION,
        })
        if (choiceError) throw choiceError
        setSavedChoice(marketingChoice)
      }

      toast({
        title: t("settings.notifications.preferencesSaved"),
        description: t("settings.notifications.preferencesSavedDesc"),
      })
    } catch (error: any) {
      console.error("Error saving preferences:", error)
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
        <CardTitle>{t("settings.notifications.title")}</CardTitle>
        <CardDescription>{t("settings.notifications.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-4">
          <div className="flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            <h3 className="text-sm font-medium text-muted-foreground">{t("settings.notifications.security")}</h3>
          </div>
          <p className="text-xs text-muted-foreground -mt-2">
            {t("settings.notifications.securityDesc")}
          </p>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.signInAlerts")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.signInAlertsDesc")}</p>
              </div>
              <Switch checked disabled />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.emailConfirmation")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.emailConfirmationDesc")}</p>
              </div>
              <Switch checked disabled />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.phoneVerification")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.phoneVerificationDesc")}</p>
              </div>
              <Switch checked disabled />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.notifications.channels")}</h3>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.pushNotifications")}</p>
                <p className="text-sm text-muted-foreground">
                  {!pushSupported
                    ? "Push notifications are not supported on this browser"
                    : pushPermission === "denied"
                      ? "Push notifications are blocked. Please enable them in your browser settings."
                      : t("settings.notifications.pushDesc")}
                </p>
              </div>
              <Switch
                checked={pushSubscribed}
                disabled={!pushSupported || pushPermission === "denied" || pushLoading}
                onCheckedChange={async (checked) => {
                  const ok = checked ? await subscribePush() : await unsubscribePush()
                  if (ok) {
                    setNotifications((prev) => ({ ...prev, push: checked }))
                  } else if (checked && pushPermission !== "granted") {
                    toast({
                      title: "Permission required",
                      description: "Please allow notifications when prompted by your browser.",
                      variant: "destructive",
                    })
                  }
                }}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.emailNotifications")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.emailDesc")}</p>
              </div>
              <Switch checked={notifications.email} onCheckedChange={() => handleToggle("email")} />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.smsNotifications")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.smsDesc")}</p>
              </div>
              <Switch checked={notifications.sms} onCheckedChange={() => handleToggle("sms")} />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.notifications.tripEvent")}</h3>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.tripReminders")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.tripRemindersDesc")}</p>
              </div>
              <Switch checked={notifications.tripReminders} onCheckedChange={() => handleToggle("tripReminders")} />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.itineraryChanges")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.itineraryChangesDesc")}</p>
              </div>
              <Switch
                checked={notifications.itineraryChanges}
                onCheckedChange={() => handleToggle("itineraryChanges")}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.notifications.social")}</h3>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.likesComments")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.likesCommentsDesc")}</p>
              </div>
              <Switch checked={notifications.likesComments} onCheckedChange={() => handleToggle("likesComments")} />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.notifications.marketing")}</h3>
          <p className="text-xs text-muted-foreground -mt-2">{t("settings.notifications.marketingDesc")}</p>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.marketingPromotions")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.marketingPromotionsDesc")}</p>
              </div>
            </div>
            <div role="group" aria-label={t("settings.notifications.marketingPromotions")} className="flex flex-wrap gap-2">
              {(["yes", "no"] as const).map((answer) => (
                <Button
                  key={answer}
                  type="button"
                  aria-pressed={marketingChoice === answer}
                  variant={marketingChoice === answer ? "default" : "outline"}
                  disabled={marketingChoice === null}
                  onClick={() => setMarketingChoice(answer)}
                  className="h-auto min-h-11 whitespace-normal"
                >
                  {t(answer === "yes" ? "settings.notifications.marketingYes" : "settings.notifications.marketingNo")}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t">
          <h3 className="text-sm font-medium text-muted-foreground">{t("settings.notifications.activityEmails")}</h3>
          <p className="text-xs text-muted-foreground -mt-2">{t("settings.notifications.activityEmailsDesc")}</p>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.dailyDigest")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.dailyDigestDesc")}</p>
              </div>
              <Switch
                checked={notifications.dailyDigest}
                disabled={!notifications.email}
                aria-label={t("settings.notifications.dailyDigest")}
                onCheckedChange={() => handleToggle("dailyDigest")}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{t("settings.notifications.commentReplies")}</p>
                <p className="text-sm text-muted-foreground">{t("settings.notifications.commentRepliesDesc")}</p>
              </div>
              <Switch
                checked={notifications.commentReplies}
                disabled={!notifications.email}
                aria-label={t("settings.notifications.commentReplies")}
                onCheckedChange={() => handleToggle("commentReplies")}
              />
            </div>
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
              t("settings.notifications.savePreferences")
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
