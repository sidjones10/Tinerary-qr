"use client"

import { StartLink } from "@/components/start/start-link"
import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, MapPin, Calendar, Grid3X3, Bookmark, Share2, MoreHorizontal, ExternalLink, FileEdit, Settings, Loader2, Trash2, Edit, MessageCircle, Lock, Users, CheckCircle2, Mail, Briefcase, ChevronDown, Send, Flag, AlertTriangle } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { PUBLIC_PROFILE_COLUMNS } from "@/lib/profile-columns"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { getUserDrafts, deleteDraft, type EventDraft } from "@/app/actions/draft-actions"
import { FollowButton } from "@/components/follow-button"
import { getFollowCounts, isFollowing as checkIsFollowing } from "@/lib/follow-service"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/use-toast"
import { useAuth } from "@/providers/auth-provider"
import { PublicProfile } from "@/components/public-profile"

interface UserProfile {
  id: string
  name: string | null
  display_name: string | null
  username: string | null
  avatar_url: string | null
  bio: string | null
  location: string | null
  website: string | null
  created_at: string
  tier?: string | null
  is_verified?: boolean | null
}

interface Itinerary {
  id: string
  title: string
  description: string | null
  cover_image: string | null
  start_date: string | null
  end_date: string | null
  is_public: boolean
  created_at: string
  type: string | null
}

function MemberProfile() {
  const params = useParams()
  const router = useRouter()
  const userId = params.id as string

  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [itineraries, setItineraries] = useState<Itinerary[]>([])
  const [drafts, setDrafts] = useState<EventDraft[]>([])
  const [loading, setLoading] = useState(true)
  const [draftsLoading, setDraftsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null)
  const [draftToDelete, setDraftToDelete] = useState<string | null>(null)
  const [followCounts, setFollowCounts] = useState({ followers: 0, following: 0 })
  const [profilePrivacy, setProfilePrivacy] = useState<string>("public")
  const [viewerIsFollowing, setViewerIsFollowing] = useState(false)
  const [sponsorshipOpen, setSponsorshipOpen] = useState(false)
  const [sponsorshipForm, setSponsorshipForm] = useState({
    brandName: "",
    subject: "",
    message: "",
    budget: "",
    campaignType: "Collaboration",
  })
  const [sponsorshipSending, setSponsorshipSending] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState("")
  const [reportDescription, setReportDescription] = useState("")
  const [reportSending, setReportSending] = useState(false)
  const { toast } = useToast()

  const isOwnProfile = currentUserId === userId
  const isProfileRestricted = !isOwnProfile && (
    (profilePrivacy === "private") ||
    (profilePrivacy === "followers" && !viewerIsFollowing)
  )

  useEffect(() => {
    async function fetchProfile() {
      const supabase = createClient()

      // Get current user
      const { data: { user } } = await supabase.auth.getUser()
      setCurrentUserId(user?.id || null)

      // Fetch the profile
      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq("id", userId)
        .single()

      if (profileError) {
        console.error("Error fetching profile:", profileError)
        setError("User not found")
        setLoading(false)
        return
      }

      // `profiles` has no display_name column, so there is never one to show
      setProfile({ ...profileData, display_name: null })

      // Fetch follow counts
      const countsResult = await getFollowCounts(userId)
      if (countsResult.success && countsResult.counts) {
        setFollowCounts(countsResult.counts)
      }

      // Fetch the target user's privacy preference and enforce it
      const isOwn = user?.id === userId
      if (!isOwn) {
        const { data: privacyData } = await supabase.rpc("get_profile_privacy", {
          target_user_id: userId,
        })

        const privacy = privacyData ?? "public"
        setProfilePrivacy(privacy)

        // For "followers" mode, check whether the viewer follows this user
        let following = false
        if (privacy === "followers" && user) {
          const followResult = await checkIsFollowing(user.id, userId)
          following = followResult.isFollowing ?? false
          setViewerIsFollowing(following)
        }

        // If profile is restricted, stop here — don't load itineraries
        const restricted = privacy === "private" || (privacy === "followers" && !following)
        if (restricted) {
          setLoading(false)
          return
        }
      }

      // Fetch itineraries - all for own profile, only public for others
      let query = supabase
        .from("itineraries")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })

      if (!isOwn) {
        query = query.eq("is_public", true)
      }

      const { data: itinerariesData, error: itinerariesError } = await query

      if (!itinerariesError && itinerariesData) {
        setItineraries(itinerariesData)
      }

      // Fetch drafts if own profile
      if (isOwn) {
        setDraftsLoading(true)
        try {
          const { success, drafts: userDrafts } = await getUserDrafts()
          if (success && userDrafts) {
            setDrafts(userDrafts)
          }
        } catch (err) {
          console.error("Error fetching drafts:", err)
        } finally {
          setDraftsLoading(false)
        }
      }

      setLoading(false)
    }

    if (userId) {
      fetchProfile()
    }
  }, [userId])

  const handleShare = async () => {
    const url = `${window.location.origin}/user/${userId}`
    if (navigator.share) {
      try {
        await navigator.share({
          title: profile?.name || profile?.display_name || "User Profile",
          url: url,
        })
      } catch (err) {
        // User cancelled or error
      }
    } else {
      await navigator.clipboard.writeText(url)
      alert("Profile link copied to clipboard!")
    }
  }

  const handleSendSponsorship = async () => {
    if (!sponsorshipForm.brandName.trim() || !sponsorshipForm.subject.trim() || !sponsorshipForm.message.trim()) return
    setSponsorshipSending(true)
    try {
      const res = await fetch("/api/creator/sponsorships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creatorId: userId,
          brandName: sponsorshipForm.brandName,
          subject: sponsorshipForm.subject,
          message: sponsorshipForm.message,
          budget: sponsorshipForm.budget || undefined,
          campaignType: sponsorshipForm.campaignType,
        }),
      })
      const data = await res.json()
      if (data.success) {
        toast({ title: "Sponsorship inquiry sent!" })
        setSponsorshipOpen(false)
        setSponsorshipForm({ brandName: "", subject: "", message: "", budget: "", campaignType: "Collaboration" })
      } else {
        toast({ title: "Error", description: data.error, variant: "destructive" })
      }
    } catch {
      toast({ title: "Error", description: "Failed to send", variant: "destructive" })
    } finally {
      setSponsorshipSending(false)
    }
  }

  const handleReportUser = async () => {
    if (!reportReason) return
    setReportSending(true)
    try {
      const res = await fetch("/api/user/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportedUserId: userId,
          reason: reportReason,
          description: reportDescription.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast({ title: "Report submitted", description: "Thank you for helping keep our community safe. We'll review this report." })
        setReportOpen(false)
        setReportReason("")
        setReportDescription("")
      } else {
        toast({ title: "Error", description: data.error || "Failed to submit report", variant: "destructive" })
      }
    } catch {
      toast({ title: "Error", description: "Failed to submit report", variant: "destructive" })
    } finally {
      setReportSending(false)
    }
  }

  const handleDeleteDraft = async (draftId: string) => {
    setDeletingDraftId(draftId)
    try {
      const { success } = await deleteDraft(draftId)
      if (success) {
        setDrafts(drafts.filter(d => d.id !== draftId))
      }
    } catch (err) {
      console.error("Error deleting draft:", err)
    } finally {
      setDeletingDraftId(null)
    }
  }

  const getInitials = (name: string | null) => {
    if (!name) return "?"
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2)
  }

  const formatDate = (dateString: string | null) => {
    if (!dateString) return ""
    return new Date(dateString).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }

  const displayName = profile?.name || profile?.display_name || "Anonymous"

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50 via-pink-50 to-white dark:from-background dark:via-background dark:to-background">
        <header className="sticky top-0 z-50 bg-white/80 dark:bg-card/80 backdrop-blur-md border-b border-orange-100 dark:border-border">
          <div className="flex items-center justify-between px-4 h-14">
            <Button variant="ghost" size="icon" aria-label="Go back" onClick={() => router.back()} className="hover:bg-orange-100">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <Skeleton className="h-5 w-32" />
            <div className="w-10" />
          </div>
        </header>
        <div className="px-4 py-8">
          <div className="flex flex-col items-center gap-4">
            <Skeleton className="h-28 w-28 rounded-full" />
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-16 w-full max-w-md" />
          </div>
        </div>
      </div>
    )
  }

  if (error || !profile) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50 via-pink-50 to-white dark:from-background dark:via-background dark:to-background">
        <header className="sticky top-0 z-50 bg-white/80 dark:bg-card/80 backdrop-blur-md border-b border-orange-100 dark:border-border">
          <div className="flex items-center justify-between px-4 h-14">
            <Button variant="ghost" size="icon" aria-label="Go back" onClick={() => router.back()} className="hover:bg-orange-100">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <span className="font-semibold text-gray-800 dark:text-gray-200">Profile</span>
            <div className="w-10" />
          </div>
        </header>
        <div className="flex flex-col items-center justify-center py-20 px-4">
          <div className="w-20 h-20 rounded-full bg-gradient-to-br from-orange-200 to-pink-200 flex items-center justify-center mb-4">
            <span className="text-3xl">😢</span>
          </div>
          <p className="text-gray-500 text-lg mb-4">User not found</p>
          <Button
            className="bg-gradient-to-r from-orange-400 to-pink-400 hover:from-orange-500 hover:to-pink-500 text-white rounded-full px-6"
            onClick={() => router.push("/")}
          >
            Back to Home
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50 via-pink-50/50 to-white dark:from-background dark:via-background dark:to-background pb-20">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/80 dark:bg-card/80 backdrop-blur-md border-b border-orange-100 dark:border-border">
        <div className="flex items-center justify-between px-4 h-14">
          <Button variant="ghost" size="icon" aria-label="Go back" onClick={() => router.back()} className="hover:bg-orange-100 rounded-full">
            <ArrowLeft className="h-5 w-5 text-gray-700" />
          </Button>
          <span className="font-semibold text-gray-800 dark:text-gray-200">{profile.username ? `@${profile.username}` : displayName}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More options" className="hover:bg-orange-100 rounded-full">
                <MoreHorizontal className="h-5 w-5 text-gray-700" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-xl">
              <DropdownMenuItem onClick={handleShare} className="rounded-lg">
                <Share2 className="h-4 w-4 mr-2" />
                Share Profile
              </DropdownMenuItem>
              {profile.website && (
                <DropdownMenuItem asChild className="rounded-lg">
                  <a href={profile.website} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4 mr-2" />
                    Visit Website
                  </a>
                </DropdownMenuItem>
              )}
              {isOwnProfile && (
                <DropdownMenuItem asChild className="rounded-lg">
                  <Link href="/settings">
                    <Settings className="h-4 w-4 mr-2" />
                    Settings
                  </Link>
                </DropdownMenuItem>
              )}
              {!isOwnProfile && currentUserId && (
                <DropdownMenuItem
                  className="rounded-lg text-red-600 focus:text-red-600"
                  onClick={() => setReportOpen(true)}
                >
                  <Flag className="h-4 w-4 mr-2" />
                  Report User
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Profile Info */}
      <div className="px-4 py-8">
        <div className="flex flex-col items-center text-center">
          {/* Avatar with gradient ring */}
          <div className="relative">
            <div className="absolute inset-0 bg-gradient-to-br from-orange-400 to-pink-500 rounded-full p-1 -m-1" />
            <Avatar className="h-28 w-28 border-4 border-white shadow-xl relative">
              <AvatarImage src={profile.avatar_url || undefined} alt={displayName} />
              <AvatarFallback className="text-2xl bg-gradient-to-br from-orange-400 to-pink-500 text-white font-bold">
                {getInitials(displayName)}
              </AvatarFallback>
            </Avatar>
          </div>

          <div className="flex items-center gap-2 mt-5">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{displayName}</h1>
            {(profile.tier === "creator" || profile.tier === "business" || profile.is_verified) && (
              <CheckCircle2 className="h-6 w-6 text-[#7C3AED] shrink-0" />
            )}
          </div>

          {profile.username && (
            <div className="flex items-center gap-2">
              <p className="text-orange-600 font-medium">@{profile.username}</p>
              {profile.tier === "creator" && (
                <span className="text-xs font-medium text-[#7C3AED] bg-[#7C3AED]/10 px-2 py-0.5 rounded-full">Creator</span>
              )}
              {profile.tier === "business" && (
                <span className="text-xs font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">Business</span>
              )}
            </div>
          )}

          {!isProfileRestricted && profile.bio && (
            <p className="mt-4 text-gray-600 max-w-md leading-relaxed px-4">
              {profile.bio}
            </p>
          )}

          {!isProfileRestricted && (
            <div className="flex items-center gap-4 mt-4 text-sm text-gray-500">
              {profile.location && (
                <div className="flex items-center gap-1 bg-white/60 dark:bg-card/60 px-3 py-1 rounded-full">
                  <MapPin className="h-3.5 w-3.5 text-orange-500" />
                  <span>{profile.location}</span>
                </div>
              )}
              <div className="flex items-center gap-1 bg-white/60 dark:bg-card/60 px-3 py-1 rounded-full">
                <Calendar className="h-3.5 w-3.5 text-pink-500" />
                <span>Joined {formatDate(profile.created_at)}</span>
              </div>
            </div>
          )}

          {/* Stats — hidden for restricted profiles */}
          {!isProfileRestricted && (
            <div className="flex items-center justify-center gap-2 mt-6 w-full max-w-sm">
              <div className="flex-1 text-center bg-white/70 dark:bg-card/70 backdrop-blur-sm rounded-2xl py-4 px-3 shadow-sm">
                <p className="text-2xl font-bold bg-gradient-to-r from-orange-500 to-pink-500 bg-clip-text text-transparent">{itineraries.length}</p>
                <p className="text-xs text-gray-500 mt-1">Itineraries</p>
              </div>
              <Link href={`/followers/${userId}`} className="flex-1">
                <div className="text-center bg-white/70 dark:bg-card/70 backdrop-blur-sm rounded-2xl py-4 px-3 shadow-sm hover:shadow-md transition-shadow cursor-pointer">
                  <p className="text-2xl font-bold bg-gradient-to-r from-orange-500 to-pink-500 bg-clip-text text-transparent">{followCounts.followers}</p>
                  <p className="text-xs text-gray-500 mt-1">Followers</p>
                </div>
              </Link>
              <Link href={`/following/${userId}`} className="flex-1">
                <div className="text-center bg-white/70 dark:bg-card/70 backdrop-blur-sm rounded-2xl py-4 px-3 shadow-sm hover:shadow-md transition-shadow cursor-pointer">
                  <p className="text-2xl font-bold bg-gradient-to-r from-orange-500 to-pink-500 bg-clip-text text-transparent">{followCounts.following}</p>
                  <p className="text-xs text-gray-500 mt-1">Following</p>
                </div>
              </Link>
            </div>
          )}

          {/* Action Buttons */}
          {!isOwnProfile && (
            <div className="flex items-center gap-3 mt-6 w-full max-w-sm">
              <FollowButton
                userId={userId}
                className="flex-1 rounded-full h-11"
                onFollowChange={async (isFollowingNow) => {
                  setFollowCounts(prev => ({
                    ...prev,
                    followers: isFollowingNow ? prev.followers + 1 : prev.followers - 1
                  }))
                  setViewerIsFollowing(isFollowingNow)
                  // If this unlocks a "followers only" profile, fetch itineraries
                  if (isFollowingNow && profilePrivacy === "followers") {
                    const supabase = createClient()
                    const { data } = await supabase
                      .from("itineraries")
                      .select("*")
                      .eq("user_id", userId)
                      .eq("is_public", true)
                      .order("created_at", { ascending: false })
                    if (data) setItineraries(data)
                  }
                  // If unfollowing clears access, hide itineraries
                  if (!isFollowingNow && profilePrivacy === "followers") {
                    setItineraries([])
                  }
                }}
              />
              {(profile.tier === "creator" || profile.tier === "business") ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className="flex-1 rounded-full h-11 border-orange-200 hover:bg-orange-50 hover:border-orange-300"
                    >
                      <MessageCircle className="h-4 w-4 mr-2" />
                      Message
                      <ChevronDown className="h-3 w-3 ml-1 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="rounded-xl w-56">
                    <DropdownMenuItem
                      className="rounded-lg py-2.5"
                      onClick={() => router.push(`/messages?with=${userId}`)}
                    >
                      <MessageCircle className="h-4 w-4 mr-2" />
                      Direct Message
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="rounded-lg py-2.5"
                      onClick={() => setSponsorshipOpen(true)}
                    >
                      <Briefcase className="h-4 w-4 mr-2" />
                      Sponsorship Inquiry
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Button
                  variant="outline"
                  className="flex-1 rounded-full h-11 border-orange-200 hover:bg-orange-50 hover:border-orange-300"
                  onClick={() => router.push(`/messages?with=${userId}`)}
                >
                  <MessageCircle className="h-4 w-4 mr-2" />
                  Message
                </Button>
              )}
              <Button
                variant="outline"
                size="icon"
                onClick={handleShare}
                aria-label="Share profile"
                className="rounded-full h-11 w-11 border-orange-200 hover:bg-orange-50 hover:border-orange-300"
              >
                <Share2 className="h-4 w-4" />
              </Button>
            </div>
          )}

          {isOwnProfile && (
            <div className="flex items-center gap-3 mt-6">
              <Button
                variant="outline"
                className="rounded-full px-6 h-11 border-orange-200 hover:bg-orange-50 hover:border-orange-300 gap-2"
                asChild
              >
                <Link href="/settings?section=profile">
                  <FileEdit className="h-4 w-4" />
                  Edit Profile
                </Link>
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={handleShare}
                aria-label="Share profile"
                className="rounded-full h-11 w-11 border-orange-200 hover:bg-orange-50 hover:border-orange-300"
              >
                <Share2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Restricted Profile Message */}
      {isProfileRestricted && (
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
          <div className="w-20 h-20 rounded-full bg-gradient-to-br from-orange-100 to-pink-100 flex items-center justify-center mb-4">
            {profilePrivacy === "private" ? (
              <Lock className="h-8 w-8 text-orange-500" />
            ) : (
              <Users className="h-8 w-8 text-orange-500" />
            )}
          </div>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">
            {profilePrivacy === "private" ? "This Account is Private" : "Followers Only"}
          </h2>
          <p className="text-gray-500 max-w-xs">
            {profilePrivacy === "private"
              ? "This user has set their profile to private."
              : "Follow this account to see their itineraries and profile details."}
          </p>
        </div>
      )}

      {/* Content Tabs */}
      {!isProfileRestricted && <Tabs defaultValue="itineraries" className="w-full">
        <TabsList className="w-full justify-start rounded-none bg-transparent h-14 px-4 border-b border-orange-100">
          <TabsTrigger
            value="itineraries"
            className="flex-1 data-[state=active]:border-b-2 data-[state=active]:border-orange-500 data-[state=active]:text-orange-600 data-[state=active]:shadow-none rounded-none text-gray-500 font-medium"
          >
            <Grid3X3 className="h-4 w-4 mr-2" />
            Itineraries
          </TabsTrigger>
          {isOwnProfile && (
            <TabsTrigger
              value="drafts"
              className="flex-1 data-[state=active]:border-b-2 data-[state=active]:border-orange-500 data-[state=active]:text-orange-600 data-[state=active]:shadow-none rounded-none text-gray-500 font-medium"
            >
              <FileEdit className="h-4 w-4 mr-2" />
              Drafts
            </TabsTrigger>
          )}
          <TabsTrigger
            value="saved"
            className="flex-1 data-[state=active]:border-b-2 data-[state=active]:border-orange-500 data-[state=active]:text-orange-600 data-[state=active]:shadow-none rounded-none text-gray-500 font-medium"
          >
            <Bookmark className="h-4 w-4 mr-2" />
            Saved
          </TabsTrigger>
        </TabsList>

        <TabsContent value="itineraries" className="mt-0">
          {itineraries.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-orange-100 to-pink-100 flex items-center justify-center mb-4">
                <Grid3X3 className="h-7 w-7 text-orange-400" />
              </div>
              <p className="text-gray-500 mb-4">
                {isOwnProfile ? "You haven't created any itineraries yet" : "No public itineraries yet"}
              </p>
              {isOwnProfile && (
                <Button
                  className="bg-gradient-to-r from-orange-400 to-pink-500 hover:from-orange-500 hover:to-pink-600 text-white rounded-full px-6"
                  asChild
                >
                  <StartLink>start something</StartLink>
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1 p-1">
              {itineraries.map((itinerary) => (
                <Link
                  key={itinerary.id}
                  href={`/event/${itinerary.id}`}
                  className="relative aspect-square group overflow-hidden rounded-lg"
                >
                  <img
                    src={itinerary.cover_image || "/placeholder.svg"}
                    alt={itinerary.title}
                    className="w-full h-full object-cover transition-transform group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2">
                    <div className="text-white">
                      <p className="font-semibold text-sm line-clamp-1">{itinerary.title}</p>
                      {itinerary.start_date && (
                        <p className="text-xs opacity-80">{formatDate(itinerary.start_date)}</p>
                      )}
                    </div>
                  </div>
                  {isOwnProfile && !itinerary.is_public && (
                    <div className="absolute top-2 right-2 px-2 py-0.5 text-xs bg-orange-500/90 text-white rounded-full">
                      Private
                    </div>
                  )}
                </Link>
              ))}
            </div>
          )}
        </TabsContent>

        {isOwnProfile && (
          <TabsContent value="drafts" className="mt-0 px-4 py-4">
            {draftsLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
              </div>
            ) : drafts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                <div className="w-16 h-16 rounded-full bg-gradient-to-br from-orange-100 to-pink-100 flex items-center justify-center mb-4">
                  <FileEdit className="h-7 w-7 text-orange-400" />
                </div>
                <p className="text-gray-500 mb-4">No drafts saved</p>
                <Button
                  className="bg-gradient-to-r from-orange-400 to-pink-500 hover:from-orange-500 hover:to-pink-600 text-white rounded-full px-6"
                  asChild
                >
                  <StartLink>start something</StartLink>
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {drafts.map((draft) => (
                  <Card key={draft.id} className="overflow-hidden rounded-2xl border-orange-100 shadow-sm hover:shadow-md transition-shadow">
                    {draft.cover_image && (
                      <div className="aspect-video w-full overflow-hidden">
                        <img
                          src={draft.cover_image}
                          alt={draft.title || "Draft"}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <CardHeader className="pb-2">
                      <CardTitle className="text-lg line-clamp-1">{draft.title || "Untitled Draft"}</CardTitle>
                      <CardDescription>
                        Last edited {formatDate(draft.updated_at || draft.created_at)}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pb-2">
                      <p className="line-clamp-2 text-sm text-gray-500">
                        {draft.description || "No description"}
                      </p>
                    </CardContent>
                    <CardFooter className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 rounded-full border-orange-200 hover:bg-orange-50"
                        onClick={() => router.push(`/create?draftId=${draft.id}`)}
                      >
                        <Edit className="h-4 w-4 mr-1" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-full text-red-500 hover:text-red-600 hover:bg-red-50 border-red-200"
                        disabled={deletingDraftId === draft.id}
                        onClick={() => setDraftToDelete(draft.id)}
                      >
                        {deletingDraftId === draft.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        )}

        <TabsContent value="saved" className="mt-0">
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-orange-100 to-pink-100 flex items-center justify-center mb-4">
              <Bookmark className="h-7 w-7 text-orange-400" />
            </div>
            <p className="text-gray-500">
              {isOwnProfile ? "Your saved itineraries will appear here" : "Saved itineraries are private"}
            </p>
          </div>
        </TabsContent>
      </Tabs>}

      {/* Delete Draft Confirmation Dialog */}
      <Dialog open={!!draftToDelete} onOpenChange={(open) => !open && setDraftToDelete(null)}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Delete Draft?</DialogTitle>
            <DialogDescription>
              This action cannot be undone. This will permanently delete your draft.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDraftToDelete(null)} className="rounded-full">
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="rounded-full"
              onClick={() => {
                if (draftToDelete) {
                  handleDeleteDraft(draftToDelete)
                  setDraftToDelete(null)
                }
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sponsorship Inquiry Dialog */}
      <Dialog open={sponsorshipOpen} onOpenChange={setSponsorshipOpen}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-[#7C3AED]" />
              Sponsorship Inquiry
            </DialogTitle>
            <DialogDescription>
              Send a collaboration proposal to {displayName}. This will appear in their sponsorship inbox.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sp-brand">Brand / Company Name <span className="text-destructive">*</span></Label>
              <Input
                id="sp-brand"
                placeholder="Your brand or company name"
                value={sponsorshipForm.brandName}
                onChange={(e) => setSponsorshipForm((p) => ({ ...p, brandName: e.target.value }))}
                maxLength={100}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sp-subject">Subject <span className="text-destructive">*</span></Label>
              <Input
                id="sp-subject"
                placeholder="e.g. Partnership for Summer Campaign"
                value={sponsorshipForm.subject}
                onChange={(e) => setSponsorshipForm((p) => ({ ...p, subject: e.target.value }))}
                maxLength={200}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sp-message">Message <span className="text-destructive">*</span></Label>
              <Textarea
                id="sp-message"
                placeholder="Tell the creator about the collaboration opportunity..."
                value={sponsorshipForm.message}
                onChange={(e) => setSponsorshipForm((p) => ({ ...p, message: e.target.value }))}
                maxLength={2000}
                rows={4}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sp-budget">Budget</Label>
                <Input
                  id="sp-budget"
                  placeholder="e.g. $1,000-$5,000"
                  value={sponsorshipForm.budget}
                  onChange={(e) => setSponsorshipForm((p) => ({ ...p, budget: e.target.value }))}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sp-type">Campaign Type</Label>
                <select
                  id="sp-type"
                  value={sponsorshipForm.campaignType}
                  onChange={(e) => setSponsorshipForm((p) => ({ ...p, campaignType: e.target.value }))}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="Collaboration">Collaboration</option>
                  <option value="Sponsored Content">Sponsored Content</option>
                  <option value="Brand Ambassador">Brand Ambassador</option>
                  <option value="Affiliate">Affiliate</option>
                  <option value="Event">Event</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setSponsorshipOpen(false)} className="rounded-full">
              Cancel
            </Button>
            <Button
              className="rounded-full bg-gradient-to-r from-[#7C3AED] to-[#6D28D9] hover:from-[#6D28D9] hover:to-[#5B21B6] text-white"
              disabled={
                !sponsorshipForm.brandName.trim() ||
                !sponsorshipForm.subject.trim() ||
                !sponsorshipForm.message.trim() ||
                sponsorshipSending
              }
              onClick={handleSendSponsorship}
            >
              {sponsorshipSending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              Send Inquiry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Report User Dialog */}
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-500" />
              Report User
            </DialogTitle>
            <DialogDescription>
              Help us keep the community safe. Reports are anonymous and reviewed by our team.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="report-reason">Reason <span className="text-destructive">*</span></Label>
              <select
                id="report-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">Select a reason...</option>
                <option value="harassment">Harassment or Bullying</option>
                <option value="hate_speech">Hate Speech</option>
                <option value="spam">Spam</option>
                <option value="impersonation">Impersonation</option>
                <option value="inappropriate_content">Inappropriate Content</option>
                <option value="predatory_behavior">Predatory Behavior</option>
                <option value="scam">Scam / Fraud</option>
                <option value="underage">Underage User</option>
                <option value="self_harm">Self-Harm / Dangerous Content</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="report-description">Additional Details</Label>
              <Textarea
                id="report-description"
                placeholder="Provide any additional context that may help our team review this report..."
                value={reportDescription}
                onChange={(e) => setReportDescription(e.target.value)}
                maxLength={1000}
                rows={4}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setReportOpen(false)} className="rounded-full">
              Cancel
            </Button>
            <Button
              className="rounded-full bg-red-600 hover:bg-red-700 text-white"
              disabled={!reportReason || reportSending}
              onClick={handleReportUser}
            >
              {reportSending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Flag className="h-4 w-4 mr-2" />
              )}
              Submit Report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * The author's profile, at a stable URL. Signed-out visitors get the public
 * page (name, bio, published trips); members keep the full member view.
 */
export default function UserProfilePage() {
  const { user, isLoading } = useAuth()
  const params = useParams()
  if (isLoading) {
    return <div className="brand-page min-h-screen" aria-busy="true" />
  }
  if (!user) {
    return <PublicProfile userId={params.id as string} />
  }
  return <MemberProfile />
}
