"use client"

import { StartLink } from "@/components/start/start-link"
import { isTripKind } from "@/lib/trip-type"
import { FollowingFeed } from "@/components/following-feed"

import { useState, useEffect } from "react"
import { Plus, Loader2, Calendar, MapPin, FileText, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EventCard } from "@/components/event-card"
import { DiscoveryFeed } from "@/components/discovery-feed"
import { useAuth } from "@/providers/auth-provider"
import { getUserFeed, getPersonalizedRecommendations, type FeedItem } from "@/lib/feed-service"
import { createClient } from "@/lib/supabase/client"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/components/ui/use-toast"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

// Type definitions
interface Draft {
  id: string
  user_id: string
  title: string
  description: string | null
  destination: string | null
  location: string | null
  created_at: string
  updated_at: string
  [key: string]: unknown
}

interface DiscoveryItem {
  id: string
  title: string
  description: string | null
  destination: string | null
  is_public: boolean
  user_id: string
  owner?: {
    name: string | null
    avatar_url: string | null
    username: string | null
  }
  metrics?: {
    view_count: number
    save_count: number
    trending_score: number
  }
  categories?: {
    category: string
  }[]
  [key: string]: unknown
}

// Sample data
const exampleEvents = [
  {
    id: "1",
    title: "Weekend in NYC",
    type: "Trip" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Mar 15-17, 2025",
    location: "New York, NY",
    organizer: {
      name: "Alex Rodriguez",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 6,
  },
  {
    id: "2",
    title: "Coachella Music Festival",
    type: "Event" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Apr 10, 2025 • 12:00 PM - 11:00 PM",
    location: "Indio, CA",
    organizer: {
      name: "Taylor Moore",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 12,
  },
  {
    id: "3",
    title: "Rooftop Birthday Party",
    type: "Event" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Mar 22, 2025 • 8:00 PM - 1:00 AM",
    location: "Downtown LA",
    organizer: {
      name: "You",
    },
    isOrganizer: true,
    attendees: 25,
  },
  {
    id: "4",
    title: "Wine Tasting Tour",
    type: "Event" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Mar 28, 2025 • 2:00 PM - 6:00 PM",
    location: "Napa Valley, CA",
    organizer: {
      name: "Jordan Davis",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 8,
  },
  {
    id: "5",
    title: "Tokyo Adventure",
    type: "Trip" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "May 5-15, 2025",
    location: "Tokyo, Japan",
    organizer: {
      name: "Jordan Davis",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 4,
  },
  {
    id: "6",
    title: "Beach Bonfire",
    type: "Event" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Jun 15, 2025 • 7:00 PM - 11:00 PM",
    location: "Santa Monica, CA",
    organizer: {
      name: "Samantha Lee",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 15,
  },
]

// Past events
const pastEvents = [
  {
    id: "7",
    title: "Hiking Trip",
    type: "Trip" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Feb 10-12, 2025",
    location: "Yosemite, CA",
    organizer: {
      name: "Mike Johnson",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 8,
  },
  {
    id: "8",
    title: "Art Gallery Opening",
    type: "Event" as const,
    image: "/placeholder.svg?height=400&width=600",
    date: "Jan 15, 2025 • 7:00 PM - 10:00 PM",
    location: "San Francisco, CA",
    organizer: {
      name: "Emma Wilson",
      avatar: "/placeholder.svg?height=40&width=40",
    },
    attendees: 35,
  },
]

export function FeedPage() {
  const [feedTab, setFeedTab] = useState<"forYou" | "following" | "discover">("forYou")
  const [timeTab, setTimeTab] = useState<"upcoming" | "past">("upcoming")
  const [feedItems, setFeedItems] = useState<FeedItem[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [discoveryItems, setDiscoveryItems] = useState<DiscoveryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedStats, setFeedStats] = useState({ upcoming: 0, past: 0, total: 0 })
  const { user } = useAuth()
  const { toast } = useToast()
  const router = useRouter()
  const supabase = createClient()
  const { t } = useTranslation()

  // Fetch user's drafts
  useEffect(() => {
    const fetchDrafts = async () => {
      if (!user?.id) {
        setDrafts([])
        return
      }

      try {
        const { data, error } = await supabase
          .from("drafts")
          .select("*")
          .eq("user_id", user.id)
          .order("updated_at", { ascending: false })

        if (error) {
          console.error("Error fetching drafts:", error)
          setDrafts([])
        } else {
          setDrafts(data || [])
        }
      } catch (error) {
        console.error("Error in fetchDrafts:", error)
        setDrafts([])
      }
    }

    if (feedTab === "forYou") {
      fetchDrafts()
    }
  }, [user?.id, feedTab, supabase])

  // Fetch user's feed (created + invited trips)
  useEffect(() => {
    const fetchFeed = async () => {
      if (!user?.id) {
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        const result = await getUserFeed(user.id, {
          status: timeTab,
          limit: 50,
        })

        if (result.success) {
          // Deduplicate items by ID (safety measure)
          const uniqueItems = result.items.filter(
            (item, index, self) => index === self.findIndex((t) => t.id === item.id)
          )

          setFeedItems(uniqueItems)
          setFeedStats({
            upcoming: result.upcoming,
            past: result.past,
            total: result.total,
          })
        } else {
          console.error("Error fetching feed:", result.error)
          setFeedItems([])
        }
      } catch (error) {
        console.error("Error in fetchFeed:", error)
        setFeedItems([])
      } finally {
        setLoading(false)
      }
    }

    if (feedTab === "forYou") {
      fetchFeed()
    }
  }, [user?.id, timeTab, feedTab])

  // Fetch personalized discovery
  useEffect(() => {
    const fetchDiscovery = async () => {
      if (!user?.id) return

      setLoading(true)
      try {
        const result = await getPersonalizedRecommendations(user.id, 20)

        if (result.success) {
          setDiscoveryItems(result.items)
        } else {
          console.error("Error fetching discovery:", result.error)
          setDiscoveryItems([])
        }
      } catch (error) {
        console.error("Error in fetchDiscovery:", error)
        setDiscoveryItems([])
      } finally {
        setLoading(false)
      }
    }

    if (feedTab === "discover") {
      fetchDiscovery()
    }
  }, [user?.id, feedTab])

  // Delete draft
  const handleDeleteDraft = async (draftId: string) => {
    if (!confirm(t("feed.deleteDraftConfirm"))) return

    try {
      const { error } = await supabase.from("drafts").delete().eq("id", draftId)

      if (error) throw error

      // Remove from local state
      setDrafts(drafts.filter((d) => d.id !== draftId))

      toast({
        title: t("feed.draftDeleted"),
        description: t("feed.draftDeletedDesc"),
      })
    } catch (error: any) {
      console.error("Error deleting draft:", error)
      toast({
        title: t("common.error"),
        description: t("feed.failedDeleteDraft"),
        variant: "destructive",
      })
    }
  }

  // Convert FeedItem to EventCard format
  const convertToEventCard = (item: FeedItem) => {
    const startDate = new Date(item.start_date)
    const endDate = new Date(item.end_date)

    // Determine if it's an Event or Trip
    // Same day = Event, multi-day = Trip
    const isTrip = isTripKind((item as any).kind, item.start_date, item.end_date)

    // Format date string
    let dateStr = ""
    if (!isTrip) {
      // Event (single day)
      dateStr = startDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      })
    } else {
      // Trip (multi-day)
      dateStr = `${startDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })} - ${endDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
    }

    const metrics = Array.isArray(item.metrics) ? item.metrics[0] : item.metrics

    return {
      id: item.id,
      title: item.title,
      type: isTrip ? ("Trip" as const) : ("Event" as const),
      image: item.image_url || "/placeholder.svg?height=400&width=600",
      date: dateStr,
      location: item.location || "Location TBD",
      organizer: {
        id: item.user_id,
        name: item.owner?.name || "Unknown",
        avatar: item.owner?.avatar_url || "/placeholder.svg?height=40&width=40",
      },
      isOrganizer: !item.is_invited,
      attendees: 0, // We'll need to fetch this separately if needed
      like_count: metrics?.like_count || 0,
      comment_count: metrics?.comment_count || 0,
    }
  }

  return (
    <div
      className="min-h-screen"
    >
      <div className="container mx-auto px-4 py-4">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-2xl font-bold">{t("feed.yourFeed")}</h1>
          <Button asChild className="btn-sunset">
            <StartLink>
              <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
              {t("feed.createNew")}
            </StartLink>
          </Button>
        </div>

        {/* Feed Tabs */}
        <div className="bg-white dark:bg-card rounded-full p-1 mb-4 inline-flex w-full max-w-md mr-3">
          <button
            className={`flex-1 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
              feedTab === "forYou" ? "bg-[#FF9B7D] text-white" : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
            onClick={() => setFeedTab("forYou")}
          >
            {t("feed.forYou")}
          </button>
          <button
            className={`flex-1 px-6 py-2 rounded-full text-sm font-medium transition-colors ${
              feedTab === "following" ? "bg-[#FF9B7D] text-white" : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
            onClick={() => setFeedTab("following")}
          >
            {t("feed.following", "Following")}
          </button>
          <button
            className={`flex-1 px-6 py-2 rounded-full text-sm font-medium transition-colors ${
              feedTab === "discover" ? "bg-[#FF9B7D] text-white" : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
            onClick={() => setFeedTab("discover")}
          >
            {t("feed.discover")}
          </button>
        </div>

        {feedTab === "forYou" && (
          <>
            {/* Drafts Section */}
            {drafts.length > 0 && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold flex items-center gap-2">
                    <FileText className="h-5 w-5" />
                    {t("feed.drafts")}
                    <Badge variant="secondary">{drafts.length}</Badge>
                  </h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
                  {drafts.map((draft) => (
                    <div
                      key={draft.id}
                      className="relative border rounded-lg p-4 bg-white dark:bg-card shadow-sm hover:shadow-md transition-shadow"
                    >
                      <Badge
                        variant="outline"
                        className="absolute top-3 right-3 bg-yellow-50 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 border-yellow-200 dark:border-yellow-700"
                      >
                        {t("feed.draft")}
                      </Badge>
                      <div className="pr-16">
                        <h3 className="font-semibold text-lg mb-1">{draft.title || t("feed.untitled")}</h3>
                        {draft.location && (
                          <div className="flex items-center text-sm text-muted-foreground mb-2">
                            <MapPin className="h-3 w-3 mr-1" />
                            {draft.location}
                          </div>
                        )}
                        {draft.description && (
                          <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
                            {draft.description}
                          </p>
                        )}
                        <div className="text-xs text-muted-foreground mb-3">
                          {t("feed.lastEdited")} {new Date(draft.updated_at).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex gap-2 mt-4">
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => router.push(`/create?draftId=${draft.id}`)}
                        >
                          {t("feed.continueEditing")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDeleteDraft(draft.id)}
                          className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:text-red-300 dark:hover:bg-red-900/30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Time Tabs - Only show for "For You" tab */}
            <div className="bg-white dark:bg-card rounded-full p-1 mb-8 inline-flex w-full max-w-md">
              <button
                className={`flex-1 px-6 py-2 rounded-full text-sm font-medium transition-colors ${
                  timeTab === "upcoming" ? "bg-[#FF9B7D] text-white" : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                }`}
                onClick={() => setTimeTab("upcoming")}
              >
                {t("feed.upcoming")}
              </button>
              <button
                className={`flex-1 px-6 py-2 rounded-full text-sm font-medium transition-colors ${
                  timeTab === "past" ? "bg-[#FF9B7D] text-white" : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                }`}
                onClick={() => setTimeTab("past")}
              >
                {t("feed.past")}
              </button>
            </div>

            {/* Event Grid */}
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : feedItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Calendar className="h-16 w-16 text-gray-300 dark:text-gray-600 mb-4" />
                <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-200 mb-2">
                  {timeTab === "upcoming" ? t("feed.noUpcomingTrips") : t("feed.noPastTrips")}
                </h3>
                <p className="text-gray-500 dark:text-gray-400 mb-4">
                  {timeTab === "upcoming"
                    ? t("feed.createFirstTrip")
                    : t("feed.pastAdventures")}
                </p>
                {timeTab === "upcoming" && (
                  <Button asChild className="btn-sunset">
                    <StartLink>
                      <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
                      {t("feed.createTrip")}
                    </StartLink>
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {feedItems.map((item) => (
                  <EventCard key={item.id} event={convertToEventCard(item)} />
                ))}
              </div>
            )}
          </>
        )}

        {feedTab === "following" && user?.id && <FollowingFeed userId={user.id} />}

        {feedTab === "discover" && (
          <div className="w-full max-w-4xl mx-auto">
            <DiscoveryFeed />
          </div>
        )}
      </div>
    </div>
  )
}
