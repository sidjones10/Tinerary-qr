"use client"

import type React from "react"

import { useState, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/providers/auth-provider"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Loader2, Pencil, Upload } from "lucide-react"
import { useToast } from "@/components/ui/use-toast"
import { createClient } from "@/lib/supabase/client"
import { compressImage, deleteImage } from "@/lib/storage-service"
import { EnterpriseBrandedProfile } from "@/components/enterprise-branded-profile"
import type { BusinessTierSlug } from "@/lib/tiers"
import type { EnterpriseBrandingConfig } from "@/lib/enterprise"
import {
  getBusinessSubscription,
  getEffectiveTier,
} from "@/lib/business-tier-service"
import { saveBrandingConfig } from "@/app/actions/business-actions"
import {
  EMPTY_PROFILE_FORM,
  PROFILE_PLACEHOLDERS,
  changedFields,
  profileToForm,
  profileUpdate,
  saveButton,
  type ProfileForm,
  type SaveState,
} from "@/lib/profile-form"

export function ProfileSettings() {
  const { t } = useTranslation()
  const { user, refreshSession } = useAuth()
  // Loading the saved values and saving the form are separate things: the
  // button only ever says "saving…" while a save is running.
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "failed">("loading")
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [saved, setSaved] = useState<ProfileForm | null>(null)
  const [reload, setReload] = useState(0)
  const { toast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [formData, setFormData] = useState<ProfileForm>(EMPTY_PROFILE_FORM)
  const [originalUsername, setOriginalUsername] = useState("")
  const [checkingUsername, setCheckingUsername] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [avatarPath, setAvatarPath] = useState<string | null>(null)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  // A saved address that no longer loads is not a photo, so there is nothing to remove.
  const [avatarBroken, setAvatarBroken] = useState(false)
  const [businessTier, setBusinessTier] = useState<BusinessTierSlug | null>(null)
  const [brandingConfig, setBrandingConfig] = useState<EnterpriseBrandingConfig | null>(null)
  const [businessId, setBusinessId] = useState<string | null>(null)
  const [savingBranding, setSavingBranding] = useState(false)

  useEffect(() => {
    const fetchProfile = async () => {
      if (user) {
        setLoadState("loading")
        try {
          const supabase = createClient()
          let { data, error } = await supabase
            .from("my_profile")
            .select("name, username, bio, location, website, phone, avatar_url, avatar_path")
            .eq("id", user.id)
            .maybeSingle()

          // The public profile reads the profiles table. If the private view
          // gives nothing, read the same saved values from there.
          if (error || !data) {
            const fallback = await supabase
              .from("profiles")
              .select("name, username, bio, location, website, avatar_url, avatar_path")
              .eq("id", user.id)
              .maybeSingle()
            data = (fallback.data as typeof data) ?? null
            error = fallback.error
          }

          if (error || !data) {
            console.error("Error fetching profile:", error)
            setLoadState("failed")
            return
          }

          const loaded = profileToForm(data, user)
          setFormData(loaded)
          setSaved(loaded)
          setSaveState("idle")
          setOriginalUsername(loaded.username)
          setAvatarUrl(data.avatar_url || null)
          setAvatarPath(data.avatar_path || null)
          setLoadState("loaded")

          // Check if user has business mode enabled before showing business features
          const { data: prefs } = await supabase
            .from("user_preferences")
            .select("business_preferences")
            .eq("user_id", user.id)
            .single()

          const isBusinessMode = (prefs?.business_preferences as any)?.isBusinessMode === true

          // Fetch business data + subscription for tier-aware profile editing.
          // Use .limit(1) instead of .single() to handle duplicate rows gracefully.
          const { data: bizRows } = await supabase
            .from("businesses")
            .select("id, business_tier, branding_config")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(1)
          const biz = bizRows?.[0] ?? null

          if (biz && isBusinessMode) {
            setBusinessId(biz.id)
            const sub = await getBusinessSubscription(biz.id)
            setBusinessTier(getEffectiveTier(sub, biz.business_tier as BusinessTierSlug))
            setBrandingConfig(biz.branding_config as EnterpriseBrandingConfig | null)
          } else if (!biz && isBusinessMode) {
            // No businesses row yet — check user_preferences for the tier
            // the user selected in Business settings so the branding editor
            // still renders for enterprise users who haven't formally created
            // a business record.
            const prefTier = (prefs?.business_preferences as any)?.selectedBusinessTier as
              | BusinessTierSlug
              | undefined
            if (prefTier) {
              setBusinessTier(prefTier)
            }
          }
        } catch (error) {
          console.error("Error fetching profile:", error)
          setLoadState((state) => (state === "loaded" ? state : "failed"))
        }
      }
    }

    fetchProfile()
    // Only when the signed-in person changes, or they ask to try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, reload])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }))
    setSaveState("idle")
  }

  const checkUsernameAvailability = async (username: string) => {
    if (!username || username === originalUsername) {
      return true
    }

    setCheckingUsername(true)
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from("profiles")
        .select("id")
        .eq("username", username)
        .single()

      if (error && error.code === "PGRST116") {
        // No rows returned, username is available
        return true
      }

      if (data) {
        toast({
          title: t("settings.profile.usernameTaken"),
          description: t("settings.profile.usernameTakenDesc"),
          variant: "destructive",
        })
        return false
      }

      return true
    } catch (error) {
      console.error("Error checking username:", error)
      return true // Allow proceed on error
    } finally {
      setCheckingUsername(false)
    }
  }

  const handleChangePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !user) return

    setUploadingAvatar(true)
    try {
      // Compress the image client-side before sending
      const compressedFile = await compressImage(file, 400, 400, 0.85)

      // Send to dedicated avatar endpoint that handles everything server-side:
      // upload to storage, update profiles table, update auth metadata
      const formData = new FormData()
      formData.append("file", compressedFile)

      const response = await fetch("/api/profile/avatar", {
        method: "POST",
        body: formData,
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => null)
        throw new Error(errorData?.message || `Upload failed with status ${response.status}`)
      }

      const result = await response.json()

      if (!result.success) {
        throw new Error(result.message || "Failed to upload image")
      }

      setAvatarUrl(result.url)
      setAvatarBroken(false)
      setAvatarPath(result.path)

      toast({
        title: t("settings.profile.photoUpdated"),
        description: t("settings.profile.photoUpdatedDesc"),
      })

      await refreshSession()
    } catch (error: any) {
      console.error("Error updating photo:", error)
      toast({
        title: t("common.error"),
        description: error.message || t("settings.profile.photoError", "Failed to update profile photo."),
        variant: "destructive",
      })
    } finally {
      setUploadingAvatar(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
    }
  }

  const handleRemovePhoto = async () => {
    if (!user) return

    setUploadingAvatar(true)
    try {
      // Use dedicated avatar endpoint to handle everything server-side
      const response = await fetch("/api/profile/avatar", {
        method: "DELETE",
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => null)
        throw new Error(errorData?.message || `Delete failed with status ${response.status}`)
      }

      const result = await response.json()

      if (!result.success) {
        throw new Error(result.message || "Failed to remove photo")
      }

      setAvatarUrl(null)
      setAvatarPath(null)

      toast({
        title: t("settings.profile.photoRemoved"),
        description: t("settings.profile.photoRemovedDesc"),
      })

      await refreshSession()
    } catch (error: any) {
      console.error("Error removing photo:", error)
      toast({
        title: t("common.error"),
        description: error.message || t("settings.profile.photoRemoveError", "Failed to remove profile photo."),
        variant: "destructive",
      })
    } finally {
      setUploadingAvatar(false)
    }
  }

  const handleSaveBranding = async (config: EnterpriseBrandingConfig) => {
    if (!user) return

    setSavingBranding(true)
    try {
      const result = await saveBrandingConfig(config, businessId)

      if (!result.success) {
        throw new Error(result.error || "Failed to save branding configuration.")
      }

      // If a new business was created, store its ID for future saves
      if (result.businessId && result.businessId !== businessId) {
        setBusinessId(result.businessId)
      }

      setBrandingConfig(config)
      toast({
        title: "Branding saved",
        description: "Your branded profile has been updated.",
      })
    } catch (error: any) {
      console.error("Error saving branding:", error)
      toast({
        title: t("common.error"),
        description: error.message || "Failed to save branding configuration.",
        variant: "destructive",
      })
    } finally {
      setSavingBranding(false)
    }
  }

  const dirty = saved ? changedFields(saved, formData).length > 0 : false
  const button = saveButton(saveState, loadState === "loaded", dirty)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // Nothing is written until the saved values have loaded, and only what changed is written.
    if (!user || !saved || !dirty || saveState === "saving") return
    setSaveState("saving")

    try {
      const supabase = createClient()
      const changed = changedFields(saved, formData)
      const update = profileUpdate(saved, formData)

      if (changed.includes("username") && formData.username.trim()) {
        const isAvailable = await checkUsernameAvailability(formData.username.trim())
        if (!isAvailable) {
          setSaveState("idle")
          return
        }
      }

      if (changed.includes("email")) {
        const email = formData.email.trim()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error("please enter a valid email address")
        }
        const { error: emailError } = await supabase.auth.updateUser({ email })
        if (emailError) throw new Error(`email update failed: ${emailError.message}`)
        toast({
          title: t("settings.profile.emailUpdateInitiated"),
          description: t("settings.profile.emailUpdateInitiatedDesc"),
        })
      }

      if (changed.includes("phone") && formData.phone.trim()) {
        const { error: phoneError } = await supabase.auth.updateUser({ phone: formData.phone.trim() })
        // A phone the account cannot take does not stop the rest of the save.
        if (phoneError) console.error("Phone update error:", phoneError)
      }

      // The copy of name, username and website kept on the account: only what changed.
      const account: Record<string, string> = {}
      for (const key of ["name", "username", "website"]) if (key in update) account[key] = update[key]
      if (Object.keys(account).length > 0) {
        const { error: authError } = await supabase.auth.updateUser({ data: account })
        if (authError) throw authError
      }

      if (Object.keys(update).length > 0) {
        const { error: profileError } = await supabase
          .from("profiles")
          .update({ ...update, updated_at: new Date().toISOString() })
          .eq("id", user.id)
        if (profileError) throw profileError
      }

      // The email only changes once the link in the confirmation email is opened.
      const now: ProfileForm = { ...saved, ...formData, email: saved.email }
      for (const key of Object.keys(now) as (keyof ProfileForm)[]) if (key !== "email") now[key] = now[key].trim()
      setSaved(now)
      setFormData({ ...now, email: formData.email })
      setOriginalUsername(now.username)
      setSaveState("saved")
      await refreshSession()
    } catch (error: any) {
      console.error("Error updating profile:", error)
      setSaveState("idle")
      toast({
        title: t("common.error"),
        description: error.message || t("settings.profile.updateError", "There was a problem updating your profile."),
        variant: "destructive",
      })
    }
  }

  return (
    <div className="space-y-6">
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.profile.title")}</CardTitle>
        <CardDescription>{t("settings.profile.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {loadState === "failed" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-brand-ink bg-brand-tint p-4">
            <p className="min-w-0 flex-1 text-sm">
              we couldn’t load your saved profile, so nothing here can be saved yet. nothing of yours is lost.
            </p>
            <Button type="button" variant="outline" onClick={() => setReload((n) => n + 1)}>
              try again
            </Button>
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loadState === "loading"}>
          <fieldset disabled={loadState !== "loaded"} className="m-0 min-w-0 border-0 p-0">
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="space-y-2 flex-1">
                <Label htmlFor="fullName">{t("settings.profile.fullName")}</Label>
                <Input
                  id="fullName"
                  name="fullName"
                  value={formData.fullName}
                  onChange={handleChange}
                  placeholder="Jessica Chen"
                />
              </div>

              <div className="space-y-2 flex-1">
                <Label htmlFor="username">{t("settings.profile.username")}</Label>
                <Input
                  id="username"
                  name="username"
                  value={formData.username}
                  onChange={handleChange}
                  placeholder="jesschan"
                  disabled={checkingUsername}
                />
                <p className="text-xs text-muted-foreground">
                  {t("settings.profile.usernameHint")}
                </p>
              </div>
            </div>

            <div className="flex flex-col md:flex-row gap-4">
              <div className="space-y-2 flex-1">
                <Label htmlFor="email">{t("settings.profile.emailAddress")}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="jessica@example.com"
                />
                <p className="text-xs text-muted-foreground">
                  {t("settings.profile.emailHint")}
                </p>
              </div>

              <div className="space-y-2 flex-1">
                <Label htmlFor="phone">{t("settings.profile.phone")}</Label>
                <Input
                  id="phone"
                  name="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="+1 (555) 123-4567"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="website">{t("settings.profile.website")}</Label>
              <Input
                id="website"
                name="website"
                type="url"
                value={formData.website}
                onChange={handleChange}
                placeholder="https://yourwebsite.com"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="bio">{t("settings.profile.bio")}</Label>
              <Textarea
                id="bio"
                name="bio"
                value={formData.bio}
                onChange={handleChange}
                placeholder={PROFILE_PLACEHOLDERS.bio}
                rows={4}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="location">{t("settings.profile.location")}</Label>
              <Input
                id="location"
                name="location"
                value={formData.location}
                onChange={handleChange}
                placeholder={PROFILE_PLACEHOLDERS.location}
              />
            </div>

            <div className="space-y-2">
              <Label>{t("settings.profile.profilePhoto")}</Label>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center overflow-hidden">
                  {avatarUrl ? (
                    <img
                      key={avatarUrl}
                      src={avatarUrl}
                      alt="Profile"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        console.error("Failed to load avatar:", avatarUrl)
                        // Hide broken image and show fallback
                        e.currentTarget.style.display = 'none'
                        setAvatarBroken(true)
                      }}
                    />
                  ) : (
                    <div className="text-muted-foreground">
                      <Pencil size={20} />
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleChangePhoto}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingAvatar}
                  >
                    {uploadingAvatar ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("common.uploading")}
                      </>
                    ) : (
                      <>
                        <Upload className="mr-2 h-4 w-4" />
                        {t("common.change")}
                      </>
                    )}
                  </Button>
                  {avatarUrl && !avatarBroken && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-primary hover:text-primary"
                      onClick={handleRemovePhoto}
                      disabled={uploadingAvatar}
                    >
                      {t("common.remove")}
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("settings.profile.photoHint")}
              </p>
            </div>
          </div>

          </fieldset>

          <div className="flex items-center justify-end gap-3">
            {loadState === "loading" && (
              <p role="status" className="text-sm text-brand-muted">
                loading your profile…
              </p>
            )}
            <Button type="submit" disabled={button.disabled}>
              {saveState === "saving" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              <span role="status">{button.label}</span>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>

    {/* Enterprise Branding Editor — only shown for business accounts */}
    {businessTier && (
      <EnterpriseBrandedProfile
        tier={businessTier}
        brandingConfig={brandingConfig}
        onSave={handleSaveBranding}
        saving={savingBranding}
      />
    )}
    </div>
  )
}
