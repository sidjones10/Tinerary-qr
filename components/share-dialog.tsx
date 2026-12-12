"use client"

import { useState, useEffect } from "react"
import QRCode from "qrcode"
import { Check, Copy, Download, Facebook, Link2, Share2, Twitter, QrCode as QrCodeIcon, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/components/ui/use-toast"
import { recordInteraction } from "@/lib/feed-service"
import { countShare, logGrowthEvent } from "@/lib/growth"
import { getCanonicalTripUrl, getShareTripUrl } from "@/components/copy-trip-link-button"
import { useShareToken } from "@/lib/share-link"
import { publicOrigin } from "@/lib/trip-link"

interface ShareDialogProps {
  /** "trip" or "event": the word used for this one. */
  noun?: "trip" | "event"
  itineraryId: string
  /** The trip's slug, so every link here is the short one. */
  slug?: string | null
  title: string
  description?: string
  trigger?: React.ReactNode
  userId?: string
  isOwner?: boolean
  invitationsEnabled?: boolean
  onInvitationsEnabledChange?: (enabled: boolean) => void
}

export function ShareDialog({ noun = "trip", itineraryId, slug, title, description, trigger, userId, isOwner = false, invitationsEnabled = true, onInvitationsEnabledChange }: ShareDialogProps) {
  const [copied, setCopied] = useState(false)
  const [qrCodeUrl, setQrCodeUrl] = useState<string>("")
  const [open, setOpen] = useState(false)
  const [inviteMessageCopied, setInviteMessageCopied] = useState(false)
  const [togglingInvites, setTogglingInvites] = useState(false)
  const { toast } = useToast()

  // The owner's share carries the share mark, so friends are asked "are you in?";
  // anyone else passing it on shares the plain address (story 83).
  // The owner hands out the plan's share link (story 89).
  const token = useShareToken(itineraryId, isOwner)
  const shareUrl = isOwner ? getShareTripUrl(itineraryId, slug, token) : getCanonicalTripUrl(itineraryId, slug)
  const inviteUrl = `${isOwner && token ? `${publicOrigin()}/p/${token}` : getCanonicalTripUrl(itineraryId, slug)}?invite=true`
  const inviteMessage = `You're invited to ${title}! 🎉\n${inviteUrl}`
  const [inviteCopied, setInviteCopied] = useState(false)

  useEffect(() => {
    if (open) {
      // Track share interaction
      logGrowthEvent("share_tapped", itineraryId)
      // Signed in, recordInteraction counts the share. Signed out it does
      // nothing, so the share is counted directly.
      if (userId) {
        recordInteraction(userId, itineraryId, "share").catch((error) => {
          console.error("Error recording share interaction:", error)
        })
      } else {
        countShare(itineraryId)
      }
    }
  }, [open, itineraryId, userId])

  // The QR code carries the share link, so it waits for it.
  useEffect(() => {
    if (open) generateQRCode()
  }, [open, shareUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  const generateQRCode = async () => {
    try {
      const url = await QRCode.toDataURL(shareUrl, {
        width: 300,
        margin: 2,
        color: {
          dark: "#000000",
          light: "#FFFFFF",
        },
      })
      setQrCodeUrl(url)
    } catch (error) {
      console.error("Error generating QR code:", error)
    }
  }

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      toast({
        title: "Link copied!",
        description: "The link has been copied to your clipboard.",
      })
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to copy link",
        variant: "destructive",
      })
    }
  }

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: title,
          text: (isOwner && invitationsEnabled) ? `You're invited to ${title}! 🎉` : `Check out ${title}!`,
          url: (isOwner && invitationsEnabled) ? inviteUrl : shareUrl,
        })
      } catch (error: any) {
        // User cancelled or error occurred
        if (error.name !== "AbortError") {
          console.error("Error sharing:", error)
        }
      }
    } else {
      // Fallback to copy
      copyToClipboard()
    }
  }

  const shareToSocial = (platform: string) => {
    const encodedUrl = encodeURIComponent(shareUrl)
    const encodedTitle = encodeURIComponent(title)

    let shareLink = ""

    switch (platform) {
      case "facebook":
        shareLink = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`
        break
      case "twitter":
        shareLink = `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`
        break
      case "linkedin":
        shareLink = `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`
        break
      case "whatsapp":
        shareLink = (isOwner && invitationsEnabled)
          ? `https://wa.me/?text=${encodeURIComponent(`You're invited to ${title}! 🎉 ${inviteUrl}`)}`
          : `https://wa.me/?text=${encodeURIComponent(`Check out ${title}! ${shareUrl}`)}`
        break
      default:
        return
    }

    window.open(shareLink, "_blank", "width=600,height=400")
  }

  const downloadQRCode = () => {
    if (!qrCodeUrl) return

    const link = document.createElement("a")
    link.download = `${title.replace(/\s+/g, "-")}-qr-code.png`
    link.href = qrCodeUrl
    link.click()

    toast({
      title: "QR Code downloaded!",
      description: "The QR code has been saved to your downloads.",
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || (
          <Button variant="outline" size="sm">
            <Share2 className="h-4 w-4 mr-2" />
            Share
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share "{title}"</DialogTitle>
          <DialogDescription>Share this {noun} with friends and family</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="link" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="link">Link</TabsTrigger>
            <TabsTrigger value="social">Social</TabsTrigger>
            <TabsTrigger value="qr">QR Code</TabsTrigger>
          </TabsList>

          <TabsContent value="link" className="space-y-4">
            {/* Invitations toggle — only shown to owner */}
            {isOwner && (
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <Label htmlFor="invite-toggle" className="text-sm font-medium">Allow invitations</Label>
                  <p className="text-xs text-muted-foreground">
                    {invitationsEnabled
                      ? "Invite link is active — anyone with it can RSVP"
                      : "Invite link is disabled — no new RSVPs allowed"}
                  </p>
                </div>
                <Switch
                  id="invite-toggle"
                  checked={invitationsEnabled}
                  disabled={togglingInvites}
                  onCheckedChange={async (checked) => {
                    setTogglingInvites(true)
                    try {
                      const res = await fetch(`/api/itineraries/${itineraryId}/invitations-toggle`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ enabled: checked }),
                      })
                      const data = await res.json()
                      if (!res.ok) throw new Error(data.error || "Failed to update")
                      onInvitationsEnabledChange?.(checked)
                      toast({
                        title: checked ? "Invitations enabled" : "Invitations disabled",
                        description: checked
                          ? "People can RSVP via the invite link again."
                          : "The invite link is now invalid. Existing guests are not affected.",
                      })
                    } catch (err: any) {
                      toast({ title: "Error", description: err.message, variant: "destructive" })
                    } finally {
                      setTogglingInvites(false)
                    }
                  }}
                />
              </div>
            )}

            {/* Invite message — only shown to itinerary owner when invitations are enabled */}
            {isOwner && invitationsEnabled && (
              <div className="rounded-lg border bg-gradient-to-r from-orange-50 to-pink-50 dark:from-orange-950/20 dark:to-pink-950/20 p-4 space-y-3">
                <p className="text-sm font-medium text-foreground">Send this to your friends:</p>
                <div className="rounded-md bg-white dark:bg-gray-900 border p-3 text-sm text-foreground whitespace-pre-line">
                  {inviteMessage}
                </div>
                <Button
                  className="w-full"
                  onClick={async () => {
                    await navigator.clipboard.writeText(inviteMessage)
                    setInviteMessageCopied(true)
                    toast({ title: "Invite message copied!", description: "Paste it in a text, DM, or group chat." })
                    setTimeout(() => setInviteMessageCopied(false), 2000)
                  }}
                >
                  {inviteMessageCopied ? (
                    <><Check className="mr-2 h-4 w-4" /> Copied!</>
                  ) : (
                    <><Copy className="mr-2 h-4 w-4" /> Copy Invite Message</>
                  )}
                </Button>
              </div>
            )}

            {/* Invite link — only shown to itinerary owner when invitations are enabled */}
            {isOwner && invitationsEnabled && (
              <div className="space-y-2">
                <Label htmlFor="invite-link">Invite Link</Label>
                <p className="text-xs text-muted-foreground">Anyone with this link can RSVP to your event</p>
                <div className="flex gap-2">
                  <Input id="invite-link" value={inviteUrl} readOnly className="flex-1" />
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={async () => {
                      await navigator.clipboard.writeText(inviteUrl)
                      setInviteCopied(true)
                      toast({ title: "Invite link copied!", description: "Share this link so people can RSVP." })
                      setTimeout(() => setInviteCopied(false), 2000)
                    }}
                    aria-label={inviteCopied ? "Copied" : "Copy invite link"}
                  >
                    {inviteCopied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="link">View-only Link</Label>
              <div className="flex gap-2">
                <Input id="link" value={shareUrl} readOnly className="flex-1" />
                <Button variant="outline" size="icon" onClick={copyToClipboard} aria-label={copied ? "Copied" : "Copy link"}>
                  {copied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
              <Button className="w-full" onClick={handleNativeShare}>
                <Share2 className="mr-2 h-4 w-4" />
                Share via...
              </Button>
            )}
          </TabsContent>

          <TabsContent value="social" className="space-y-4">
            <div className="space-y-2">
              <Label>Share on Social Media</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => shareToSocial("facebook")}>
                  <Facebook className="mr-2 h-4 w-4 text-blue-600" />
                  Facebook
                </Button>
                <Button variant="outline" onClick={() => shareToSocial("twitter")}>
                  <Twitter className="mr-2 h-4 w-4 text-blue-400" />
                  Twitter
                </Button>
                <Button variant="outline" onClick={() => shareToSocial("linkedin")}>
                  <Link2 className="mr-2 h-4 w-4 text-blue-700" />
                  LinkedIn
                </Button>
                <Button variant="outline" onClick={() => shareToSocial("whatsapp")}>
                  <svg
                    className="mr-2 h-4 w-4 text-green-500"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                  </svg>
                  WhatsApp
                </Button>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="qr" className="space-y-4">
            <div className="space-y-2">
              <Label>QR Code</Label>
              <div className="flex flex-col items-center gap-4">
                {qrCodeUrl ? (
                  <>
                    <div className="bg-white dark:bg-white p-4 rounded-lg border">
                      <img src={qrCodeUrl} alt="QR Code" className="w-64 h-64" />
                    </div>
                    <Button variant="outline" onClick={downloadQRCode} className="w-full">
                      <Download className="mr-2 h-4 w-4" />
                      Download QR Code
                    </Button>
                    <p className="text-sm text-muted-foreground text-center">
                      Scan this QR code to quickly access this {noun}
                    </p>
                  </>
                ) : (
                  <div className="flex items-center justify-center h-64">
                    <p className="text-muted-foreground">Generating QR code...</p>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
