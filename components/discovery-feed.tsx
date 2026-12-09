"use client"

import { useState, useRef, useEffect } from "react"
import { Bookmark, Calendar, ExternalLink, Heart, MapPin, MessageCircle, Share2, Star, Sparkles, Tag } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { getTrendingItineraries, recordInteraction } from "@/lib/feed-service"
import { createClient } from "@/lib/supabase/client"
import { useAuth } from "@/providers/auth-provider"
import { notifyNewLike } from "@/lib/notification-service"
import { useToast } from "@/components/ui/use-toast"
import { ShareDialog } from "@/components/share-dialog"
import { InlineComments } from "@/components/inline-comments"
import { FeedItemSkeleton } from "@/components/skeleton-screens"
import Link from "next/link"
import confetti from "canvas-confetti"
import { isTripKind, tripDateLine } from "@/lib/trip-type"
import { ThemeIcon, getThemeColor } from "@/components/theme-selector"
import { getFontFamily } from "@/components/font-selector"
import { useTranslation } from "react-i18next"
import { rememberFeedPosition, takeFeedPosition } from "@/lib/feed-position"
import { FoundersListSignup } from "@/components/founders-list-signup"

interface MetricsData {
  view_count: number
  save_count: number
  like_count: number
  comment_count: number
  trending_score?: number
}

interface DiscoveryItem {
  id: string
  title: string
  description: string | null
  destination?: string | null
  is_public: boolean
  user_id: string
  image_url?: string | null
  theme?: string | null
  font?: string | null
  owner?: {
    name: string | null
    avatar_url: string | null
    username: string | null
  }
  metrics?: MetricsData | MetricsData[]
  categories?: {
    category: string
  }[]
  [key: string]: unknown
}

/**
 * A rendered card in the feed. Both real itineraries and business deals are
 * normalized into this shape by `formatDiscoveryItem`; the hardcoded
 * `fallbackItems` demo cards use it too, so the render loop sees one type.
 */
interface FeedCard {
  id: string
  title: string
  type: string
  date: string
  image: string | null
  defaultBackground?: string | null
  location: string
  likes: number
  comments: number
  saves: number
  views?: number
  description: string
  theme?: string | null
  font?: string | null
  user: {
    name: string
    username: string
    avatar: string
  }
  highlights: string[]
  promoted: boolean
  _isDeal?: boolean
  _outboundUrl?: string | null
  [key: string]: unknown
}

/**
 * Shown to logged-out visitors when no trips have been featured yet, so the
 * guest feed is never a blank box.
 */
function GuestFeedEmptyState() {
  return (
    <div className="min-h-[500px] flex items-center justify-center rounded-3xl border-2 border-brand-ink bg-brand-tint px-6 py-16 text-brand-ink shadow-[5px_5px_0_var(--brand-ink)]">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-brand">
          <MapPin className="h-8 w-8 text-brand-ink" aria-hidden="true" />
        </div>
        <h2 className="brand-heading text-2xl mb-3">We're picking the first trips</h2>
        <p className="text-neutral-700 mb-8">
          Featured trips will show up here. Leave your email and we'll tell you when the first ones are up.
        </p>
        <FoundersListSignup
          source="guest-feed-empty"
          tone="light"
          placeholder="you@example.com"
          buttonLabel="Tell me"
        />
      </div>
    </div>
  )
}

export function DiscoveryFeed() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [discoveryItems, setDiscoveryItems] = useState<DiscoveryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [mounted, setMounted] = useState(false)
  const [likedItems, setLikedItems] = useState<Set<string>>(new Set())
  const [savedItems, setSavedItems] = useState<Set<string>>(new Set())
  const { t } = useTranslation()
  const [commentsOpenFor, setCommentsOpenFor] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [touchStart, setTouchStart] = useState<number | null>(null)
  const [lastTap, setLastTap] = useState<number>(0)
  const [showHeartAnimation, setShowHeartAnimation] = useState(false)
  const [showScrollPrompt, setShowScrollPrompt] = useState(false)
  const [hasScrolled, setHasScrolled] = useState(false)
  // Touch devices get the swipe hint; everything else gets scroll / arrow keys.
  const [isTouch, setIsTouch] = useState(false)
  const { user } = useAuth()
  const { toast } = useToast()

  // Prevent hydration errors
  useEffect(() => {
    setMounted(true)
  }, [])

  // Fetch deals from promotions table to mix into feed
  const fetchDeals = async () => {
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from("promotions")
        .select(`
          id, title, type, category, image, location,
          price, original_price, discount,
          start_date, end_date, description, external_url,
          businesses (name, rating, website, logo)
        `)
        .eq("status", "active")
        .order("rank_score", { ascending: false })
        .limit(5)

      if (error || !data || data.length === 0) return []

      return data.map((p: any) => ({
        id: `deal-${p.id}`,
        _isDeal: true,
        _dealData: {
          id: p.id,
          title: p.title,
          category: p.category,
          price: p.price,
          original_price: p.original_price,
          discount: p.discount,
          location: p.location,
          description: p.description,
          image: p.image,
          external_url: p.external_url || null,
          business_name: p.businesses?.name || null,
          business_website: p.businesses?.website || null,
          business_logo: p.businesses?.logo || null,
          business_rating: p.businesses?.rating || null,
        },
        title: p.title,
        description: p.description,
        destination: p.location,
        is_public: true,
        user_id: "business",
        image_url: p.image,
        owner: {
          name: p.businesses?.name || "Business",
          avatar_url: p.businesses?.logo || null,
          username: p.businesses?.name?.toLowerCase().replace(/\s+/g, "") || "business",
        },
        metrics: [{ view_count: 0, save_count: 0, like_count: 0, comment_count: 0 }],
      }))
    } catch {
      return []
    }
  }

  // Fetch discovery feed and saved items
  const fetchDiscovery = async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    try {
      const [result, dealItems] = await Promise.all([
        getTrendingItineraries(user?.id || null, 30),
        // The guest feed is curated trips only: no promoted deals.
        user?.id ? fetchDeals() : Promise.resolve([]),
      ])

      if (result.success && result.items) {
        // Interleave deals among itineraries (every 5th item)
        const combined = [...result.items]
        dealItems.forEach((deal: any, idx: number) => {
          const insertAt = Math.min((idx + 1) * 5, combined.length)
          combined.splice(insertAt, 0, deal)
        })
        setDiscoveryItems(combined as unknown as DiscoveryItem[])

        // Show success toast on refresh
        if (isRefresh) {
          confetti({
            particleCount: 50,
            spread: 60,
            origin: { y: 0.4 },
            colors: ['#F97316', '#EC4899'],
          })
          toast({
            title: t("discover.feedRefreshed"),
            description: t("discover.foundTrips", { count: result.items.length }),
          })
        }
      }

      // Fetch user's saved items to show correct state
      if (user?.id) {
        const supabase = createClient()
        const { data: savedData } = await supabase
          .from("saved_itineraries")
          .select("itinerary_id, type")
          .eq("user_id", user.id)

        if (savedData) {
          const savedIds = new Set(savedData.filter(s => s.type === 'save').map((s) => s.itinerary_id))
          const likedIds = new Set(savedData.filter(s => s.type === 'like').map((s) => s.itinerary_id))
          setSavedItems(savedIds)
          setLikedItems(likedIds)
        }
      }
    } catch (error) {
      console.error("Error fetching discovery:", error)
      toast({
        title: t("discover.couldntLoad"),
        description: t("discover.pullToRefresh"),
        variant: "destructive",
      })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    fetchDiscovery()
  }, [user?.id])

  // Coming back from a trip page: return to the trip that was opened.
  useEffect(() => {
    if (loading || discoveryItems.length === 0) return
    const returnTo = takeFeedPosition()
    if (!returnTo) return
    const index = discoveryItems.findIndex((item) => item.id === returnTo)
    if (index <= 0) return

    // Wait a frame so the cards exist, then jump (no smooth scroll: the
    // visitor should land where they were, not watch the feed replay).
    const frame = requestAnimationFrame(() => {
      const container = scrollRef.current
      const card = container?.children[index] as HTMLElement | undefined
      if (!container || !card) return
      container.scrollTo({ top: card.offsetTop, behavior: "instant" as ScrollBehavior })
      setCurrentIndex(index)
      setHasScrolled(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [loading, discoveryItems])

  useEffect(() => {
    const query = window.matchMedia("(hover: none) and (pointer: coarse)")
    const update = () => setIsTouch(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  // Arrow keys move one trip at a time.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return

      // Leave the keys alone while someone is typing or a dialog is open.
      const target = e.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']")) return
      if (document.querySelector("[role='dialog']")) return

      const container = scrollRef.current
      if (!container || container.children.length === 0) return

      const cardHeight = (container.children[0] as HTMLElement).offsetHeight || 1
      const index = Math.round(container.scrollTop / cardHeight)
      const next = Math.min(Math.max(index + (e.key === "ArrowDown" ? 1 : -1), 0), container.children.length - 1)
      if (next === index) return

      e.preventDefault()
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      container.scrollTo({
        top: (container.children[next] as HTMLElement).offsetTop,
        behavior: reduceMotion ? "auto" : "smooth",
      })
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  // Record view when scrolling to a new item
  useEffect(() => {
    if (user?.id && discoveryItems[currentIndex]) {
      recordInteraction(user.id, discoveryItems[currentIndex].id, "view")
    }
  }, [currentIndex, user?.id, discoveryItems])

  // Scroll prompt effect for first-time users
  useEffect(() => {
    if (!mounted) return // Don't run until mounted

    // Check localStorage for first-time visit today
    const today = new Date().toDateString()
    const lastVisit = localStorage.getItem('discover_last_visit')

    if (lastVisit !== today) {
      setShowScrollPrompt(true)
      localStorage.setItem('discover_last_visit', today)
    }

    // Also show prompt if lingering on first item for 5 seconds
    const timer = setTimeout(() => {
      if (!hasScrolled && currentIndex === 0) {
        setShowScrollPrompt(true)
      }
    }, 5000)

    return () => clearTimeout(timer)
  }, [mounted, hasScrolled, currentIndex])

  // Hide prompt when user scrolls
  useEffect(() => {
    if (currentIndex > 0) {
      setHasScrolled(true)
      setShowScrollPrompt(false)
    }
  }, [currentIndex])

  // Handle like action using toggle_like RPC function
  const handleLike = async (itemId: string) => {
    console.log("[Like Debug] handleLike called with itemId:", itemId)
    console.log("[Like Debug] Current user:", user?.id)
    console.log("[Like Debug] Current likedItems:", Array.from(likedItems))

    if (!user?.id) {
      console.log("[Like Debug] No user - showing sign in toast")
      toast({
        title: t("discover.pleaseSignIn"),
        description: t("discover.signInToLike"),
        variant: "destructive",
      })
      return
    }

    try {
      const supabase = createClient()
      const newLiked = new Set(likedItems)
      const wasLiked = likedItems.has(itemId)
      console.log("[Like Debug] wasLiked:", wasLiked)

      // Use toggle_like RPC function which handles RLS properly
      console.log("[Like Debug] Calling toggle_like RPC...")
      const { data, error } = await supabase.rpc('toggle_like', {
        user_uuid: user.id,
        itinerary_uuid: itemId
      })

      console.log("[Like Debug] RPC response - data:", data, "error:", error)

      if (error) {
        console.error("[Like Debug] Error from RPC:", error)
        // Check if it's a "function does not exist" error
        if (error.message?.includes('function') || error.code === '42883') {
          toast({
            title: "Database Setup Required",
            description: "Please run the fix-likes-complete.sql script in Supabase",
            variant: "destructive",
          })
        }
        throw error
      }

      // Parse the result (handle both array and single object responses)
      const result = Array.isArray(data) && data.length > 0
        ? data[0]
        : (data && typeof data === 'object' && !Array.isArray(data))
          ? (data as { is_liked: boolean; new_like_count: number })
          : null

      console.log("[Like Debug] Parsed result:", result)

      if (result) {
        if (result.is_liked) {
          console.log("[Like Debug] Liked! Adding to liked items")
          newLiked.add(itemId)
          await recordInteraction(user.id, itemId, "like")

          // Send notification to itinerary owner (async, don't block)
          const likedItem = discoveryItems.find(item => item.id === itemId)
          if (likedItem && likedItem.user_id !== user.id) {
            // Get current user's profile info
            const { data: userProfile } = await supabase
              .from("profiles")
              .select("name, avatar_url")
              .eq("id", user.id)
              .single()

            notifyNewLike(
              likedItem.user_id,
              userProfile?.name || "Someone",
              userProfile?.avatar_url || null,
              itemId,
              likedItem.title,
              user.id
            ).catch(err => console.error("Failed to send like notification:", err))

            // Send email notification via server-side API route
            fetch("/api/notifications/email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                type: "like",
                recipientUserId: likedItem.user_id,
                eventId: itemId,
                eventTitle: likedItem.title,
              }),
            }).catch(err => console.error("Failed to send like email:", err))
          }
        } else {
          console.log("[Like Debug] Unliked! Removing from liked items")
          newLiked.delete(itemId)
        }

        // Update the like count in discoveryItems from server response
        setDiscoveryItems(prev => prev.map(item => {
          if (item.id === itemId) {
            const currentMetrics = Array.isArray(item.metrics) && item.metrics.length > 0
              ? item.metrics[0]
              : { like_count: 0, comment_count: 0, save_count: 0, view_count: 0 }
            const updatedMetrics = { ...currentMetrics, like_count: result.new_like_count }
            return { ...item, metrics: [updatedMetrics] }
          }
          return item
        }))
      } else {
        // Fallback: toggle based on previous state
        console.log("[Like Debug] No result from RPC, using fallback toggle")
        if (wasLiked) {
          newLiked.delete(itemId)
        } else {
          newLiked.add(itemId)
        }
      }

      console.log("[Like Debug] Setting likedItems to:", Array.from(newLiked))
      setLikedItems(newLiked)
    } catch (error) {
      console.error("[Like Debug] Caught error:", error)
      toast({
        title: t("common.error"),
        description: t("discover.signInToLike"),
        variant: "destructive",
      })
    }
  }

  // Handle save action using toggle_save RPC function
  const handleSave = async (itemId: string) => {
    if (!user?.id) {
      toast({
        title: t("discover.pleaseSignIn"),
        description: t("discover.signInToSave"),
        variant: "destructive",
      })
      return
    }

    try {
      const supabase = createClient()
      const newSaved = new Set(savedItems)
      const wasSaved = savedItems.has(itemId)

      // Use toggle_save RPC function which handles RLS properly
      const { data, error } = await supabase.rpc('toggle_save', {
        user_uuid: user.id,
        itinerary_uuid: itemId
      })

      if (error) {
        console.error("Error toggling save:", error)
        // Fallback to direct insert/delete
        if (wasSaved) {
          await supabase
            .from("saved_itineraries")
            .delete()
            .eq("user_id", user.id)
            .eq("itinerary_id", itemId)
            .eq("type", "save")
          newSaved.delete(itemId)
        } else {
          await supabase.from("saved_itineraries").insert({
            user_id: user.id,
            itinerary_id: itemId,
            type: "save",
          })
          newSaved.add(itemId)
          await recordInteraction(user.id, itemId, "save")
        }
      } else {
        // Parse the result
        const result = Array.isArray(data) && data.length > 0
          ? data[0]
          : (data && typeof data === 'object' && !Array.isArray(data))
            ? (data as { is_saved: boolean; new_save_count: number })
            : null

        if (result) {
          if (result.is_saved) {
            newSaved.add(itemId)
            await recordInteraction(user.id, itemId, "save")
          } else {
            newSaved.delete(itemId)
          }
        } else {
          // Fallback toggle
          if (wasSaved) {
            newSaved.delete(itemId)
          } else {
            newSaved.add(itemId)
            await recordInteraction(user.id, itemId, "save")
          }
        }
      }

      setSavedItems(newSaved)
    } catch (error) {
      console.error("Error in handleSave:", error)
    }
  }

  // Pull-to-refresh handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.touches[0].clientY)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStart === null) return

    const currentTouch = e.touches[0].clientY
    const diff = currentTouch - touchStart

    // If scrolled to top and pulling down
    if (scrollRef.current && scrollRef.current.scrollTop === 0 && diff > 80) {
      // Trigger refresh
      if (!refreshing) {
        fetchDiscovery(true)
        setTouchStart(null)
      }
    }
  }

  const handleTouchEnd = () => {
    setTouchStart(null)
  }

  // Double-tap to like (TikTok-style)
  const handleDoubleTap = (e: React.MouseEvent | React.TouchEvent, itemId: string) => {
    const currentTime = new Date().getTime()
    const tapLength = currentTime - lastTap

    if (tapLength < 300 && tapLength > 0) {
      // Double tap detected!
      if (!likedItems.has(itemId)) {
        handleLike(itemId)

        // Show heart animation
        setShowHeartAnimation(true)
        confetti({
          particleCount: 20,
          spread: 40,
          origin: { y: 0.6 },
          colors: ['#EC4899', '#F43F5E'],
        })
        setTimeout(() => setShowHeartAnimation(false), 1000)
      }
    }

    setLastTap(currentTime)
  }

  // Format sample data for display
  const formatDiscoveryItem = (item: any): FeedCard => {
    // Handle deal items
    if (item._isDeal && item._dealData) {
      const deal = item._dealData
      const outboundUrl = deal.external_url || deal.business_website
      return {
        id: item.id,
        title: deal.title,
        type: "deal" as const,
        date: deal.price != null
          ? `$${deal.price}${deal.original_price ? ` (was $${deal.original_price})` : ""}`
          : "Special Offer",
        image: deal.image || null,
        defaultBackground: !deal.image ? "var(--brand-gradient)" : null,
        location: deal.location || "Available now",
        likes: 0,
        comments: 0,
        saves: 0,
        views: 0,
        description: deal.description || "",
        theme: null,
        font: null,
        user: {
          name: deal.business_name || "Local Business",
          username: `@${(deal.business_name || "business").toLowerCase().replace(/\s+/g, "")}`,
          avatar: deal.business_logo || "/placeholder.svg?height=40&width=40",
        },
        highlights: [
          deal.discount ? `${deal.discount}% OFF` : null,
          deal.category ? deal.category.charAt(0).toUpperCase() + deal.category.slice(1) : null,
          deal.business_rating ? `${deal.business_rating} stars` : null,
          "Limited Time",
        ].filter(Boolean),
        promoted: true,
        _isDeal: true,
        _outboundUrl: outboundUrl,
        _dealId: deal.id,
      }
    }

    // Same day (or a legacy reversed range) = Event, multi-day = Trip
    const isTrip = isTripKind(item.kind, item.start_date, item.end_date)
    const dateStr = tripDateLine(item.start_date, item.end_date, item.date_tbd)

    // Metrics can come as an array from Supabase join, or as object after local state updates
    const metrics = Array.isArray(item.metrics) && item.metrics.length > 0
      ? item.metrics[0]
      : (item.metrics && typeof item.metrics === 'object' && !Array.isArray(item.metrics))
        ? item.metrics
        : null

    // Items from premium/enterprise business accounts get a featured badge
    const isFeatured = !!(item as any).finalScore && (item as any).finalScore > 0.8

    return {
      id: item.id,
      title: item.title,
      type: isTrip ? "trip" : "event",
      date: dateStr,
      image: item.image_url || null,
      // No cover photo: the brand gradient (decorative; text sits on the scrim above it).
      defaultBackground: !item.image_url ? "var(--brand-gradient)" : null,
      location: item.location || t("discover.somewhereAmazing"),
      likes: metrics?.like_count || 0,
      comments: metrics?.comment_count || 0,
      saves: metrics?.save_count || 0,
      views: metrics?.view_count || 0,
      description: item.description || "",
      theme: item.theme || null,
      font: item.font || null,
      _authorId: item.user_id || null,
      user: {
        name: item.owner?.name || item.owner?.username || "Tinerary traveler",
        // Real handle only. No username on the profile means no handle line.
        username: item.owner?.username ? `@${item.owner.username}` : "",
        avatar: item.owner?.avatar_url || "",
      },
      highlights: item.highlights || [],
      promoted: isFeatured,
    }
  }

  // Prevent hydration errors by not rendering until mounted
  if (!mounted || loading) {
    return <FeedItemSkeleton />
  }

  if (discoveryItems.length === 0 && !user) {
    return <GuestFeedEmptyState />
  }

  if (discoveryItems.length === 0) {
    return (
      <div className="h-full flex items-center justify-center bg-brand-tint rounded-3xl border-2 border-brand-ink">
        <div className="text-center">
          <MapPin className="h-16 w-16 mx-auto mb-4 text-gray-300 dark:text-gray-600" />
          <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-200 mb-2">{t("discover.noTrips")}</h3>
          <p className="text-gray-500 dark:text-gray-400">{t("discover.checkBackSoon")}</p>
        </div>
      </div>
    )
  }

  const formattedItems = discoveryItems.map(formatDiscoveryItem)

  // Sample data - keeping this as fallback
  const fallbackItems: FeedCard[] = [
    {
      id: "1",
      title: "Weekend in NYC",
      type: "trip",
      date: "Mar 15-17, 2025",
      image: "/placeholder.svg?height=600&width=400",
      location: "New York, NY",
      likes: 2453,
      comments: 128,
      saves: 342,
      description:
        "The perfect 3-day NYC itinerary! Includes all the must-see spots, best restaurants, and hidden gems.",
      user: {
        name: "Alex Rodriguez",
        username: "@alexr",
        avatar: "/placeholder.svg?height=40&width=40",
      },
      highlights: ["The Met Museum", "Central Park", "Broadway Show", "Brooklyn Bridge"],
      promoted: false,
    },
    {
      id: "2",
      title: "Sunset Rooftop Bar",
      type: "business",
      date: "Open Daily 4PM-2AM",
      image: "/placeholder.svg?height=600&width=400",
      location: "Downtown LA",
      likes: 3842,
      comments: 215,
      saves: 567,
      description:
        "Experience breathtaking views and craft cocktails at our rooftop oasis. Happy hour specials daily 4-7PM!",
      user: {
        name: "Skyline Lounge",
        username: "@skylinelounge",
        avatar: "/placeholder.svg?height=40&width=40",
      },
      highlights: ["Craft Cocktails", "Live DJ Weekends", "Small Plates", "Sunset Views"],
      promoted: true,
    },
    {
      id: "3",
      title: "Tokyo Adventure",
      type: "trip",
      date: "May 5-15, 2025",
      image: "/placeholder.svg?height=600&width=400",
      location: "Tokyo, Japan",
      likes: 8932,
      comments: 456,
      saves: 1203,
      description: "10 days in Tokyo! From traditional temples to futuristic neighborhoods, this itinerary has it all.",
      user: {
        name: "Jordan Davis",
        username: "@jordand",
        avatar: "/placeholder.svg?height=40&width=40",
      },
      highlights: ["Shibuya Crossing", "Meiji Shrine", "Robot Restaurant", "Mt. Fuji Day Trip"],
      promoted: false,
    },
    {
      id: "4",
      title: "Coastal Luxury Resort",
      type: "business",
      date: "Booking available now",
      image: "/placeholder.svg?height=600&width=400",
      location: "Malibu, CA",
      likes: 5621,
      comments: 342,
      saves: 891,
      description:
        "Escape to our beachfront paradise with private cabanas, spa services, and ocean-view dining. Special weekend packages available!",
      user: {
        name: "Malibu Shores Resort",
        username: "@malibushores",
        avatar: "/placeholder.svg?height=40&width=40",
      },
      highlights: ["Beachfront Access", "Full-Service Spa", "Ocean View Dining", "Luxury Suites"],
      promoted: true,
    },
  ]

  const handleScroll = () => {
    if (scrollRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
      const itemHeight = scrollHeight / discoveryItems.length
      const newIndex = Math.floor((scrollTop + clientHeight / 2) / itemHeight)

      if (newIndex !== currentIndex && newIndex >= 0 && newIndex < discoveryItems.length) {
        setCurrentIndex(newIndex)
      }
    }
  }

  const itemsToDisplay: FeedCard[] = formattedItems.length > 0 ? formattedItems : fallbackItems

  return (
    <div className="relative h-[calc(100vh-160px)] min-h-[500px] max-h-[900px] w-full overflow-hidden rounded-3xl border-2 border-brand-ink bg-white shadow-[5px_5px_0_var(--brand-ink)]">
      {/* Pull to refresh indicator */}
      {refreshing && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-white/90 dark:bg-card/90 backdrop-blur-md px-4 py-2 rounded-full shadow-lg flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-orange-500 animate-spin" />
          <span className="text-sm font-medium">{t("discover.refreshing")}</span>
        </div>
      )}

      {/* How to move through the feed: swipe on touch, scroll / arrow keys otherwise */}
      {showScrollPrompt && !hasScrolled && itemsToDisplay.length > 1 && (
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-50">
          <div className="bg-black/75 px-4 py-2 rounded-full shadow-lg flex items-center gap-2 text-white whitespace-nowrap">
            <span className="text-sm font-medium">
              {isTouch ? t("discover.swipeUp") : t("discover.scrollHint", "Scroll or use the ↑ ↓ arrow keys")}
            </span>
            {isTouch && <span className="text-lg" aria-hidden="true">👆</span>}
          </div>
        </div>
      )}

      <div
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label={t("discover.title")}
        className="h-full w-full overflow-y-auto overflow-x-hidden snap-y snap-mandatory scrollbar-hide"
        onScroll={handleScroll}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
      >
        {itemsToDisplay.map((item, index) => {
          const themeColor = item.theme ? getThemeColor(item.theme) : null
          const fontFamily = item.font ? getFontFamily(item.font) : "inherit"

          // Create themed border style
          const themedStyle = themeColor ? {
            boxShadow: `inset 0 0 0 3px ${themeColor}50, 0 0 20px 4px ${themeColor}30`,
          } : {}

          return (
          <div key={item.id} className="relative h-[calc(100vh-160px)] min-h-[500px] max-h-[900px] w-full snap-start snap-always">
            {/* Theme icon cluster decoration */}
            {themeColor && item.theme && item.theme !== "none" && item.theme !== "default" && (
              <div className="absolute top-16 left-5 z-30 flex items-center gap-1">
                <ThemeIcon theme={item.theme} className="h-6 w-6 drop-shadow-lg" />
                <ThemeIcon theme={item.theme} className="h-4 w-4 opacity-70 drop-shadow-lg" />
                <ThemeIcon theme={item.theme} className="h-3 w-3 opacity-50 drop-shadow-lg" />
              </div>
            )}

            <div
              className="relative h-full w-full rounded-lg overflow-hidden"
              style={themedStyle}
              onClick={(e) => handleDoubleTap(e, item.id)}
              onTouchEnd={(e) => handleDoubleTap(e, item.id)}
            >
              {item.image ? (
                <img src={item.image} alt={item.title} className="h-full w-full object-cover" />
              ) : (
                // No cover photo: the brand gradient, not a letter placeholder.
                <div
                  aria-hidden="true"
                  className="h-full w-full"
                  style={{ background: item.defaultBackground || "var(--brand-gradient)" }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

              {/* Double-tap heart animation */}
              {showHeartAnimation && currentIndex === index && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                  <Heart className="h-32 w-32 text-red-500 fill-red-500 animate-ping" />
                  <Heart className="h-32 w-32 text-red-500 fill-red-500 absolute animate-pulse" />
                </div>
              )}

              {/* Promoted badge */}
              {item.promoted && (
                <div className="absolute top-4 right-4 z-10">
                  <Badge className="bg-gradient-to-r from-amber-400 to-orange-400 border-0 flex items-center gap-1">
                    <Star className="h-3 w-3 fill-white" />
                    {t("discover.promoted")}
                  </Badge>
                </div>
              )}

              {/* Content overlay */}
              <div className="absolute bottom-0 left-0 right-0 p-6 md:p-8 text-white">
                <div className="flex items-start justify-between mb-4">
                  <div className="max-w-[80%]">
                    <Badge
                      className={
                        item.type === "deal"
                          ? "bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 border-0 text-sm px-3 py-1"
                          : item.type === "trip"
                            ? "bg-brand text-brand-ink border-0 text-sm px-3 py-1"
                            : item.type === "business"
                              ? "bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-500 hover:to-orange-500 border-0 text-sm px-3 py-1"
                              : "bg-brand text-brand-ink border-0 text-sm px-3 py-1"
                      }
                    >
                      {item.type === "deal" ? (
                        <><Tag className="h-3 w-3 mr-1" />Deal</>
                      ) : item.type === "trip" ? t("discover.trip") : item.type === "business" ? t("discover.business") : t("discover.event")}
                    </Badge>
                    <h2 className="text-2xl md:text-3xl font-bold mt-3" style={{ fontFamily }}>{item.title}</h2>
                    <div className="flex items-center text-sm md:text-base mt-2 opacity-90">
                      <MapPin className="mr-1 h-4 w-4" />
                      {item.location}
                      <span className="mx-2">•</span>
                      <Calendar className="mr-1 h-4 w-4" />
                      {item.date}
                    </div>
                  </div>
                </div>

                <p className="text-sm md:text-base mb-5 leading-relaxed opacity-90 max-w-[90%]">{item.description}</p>

                {item.highlights && item.highlights.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 md:gap-3 mb-5">
                    {item.highlights.map((highlight, i) => (
                      <div
                        key={i}
                        className="flex items-center bg-white/15 backdrop-blur-sm rounded-full px-4 py-2 text-xs md:text-sm"
                      >
                        {highlight}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Avatar className="h-8 w-8 border-2 border-white">
                      <AvatarImage src={item.user.avatar} alt={item.user.name} />
                      <AvatarFallback>{item.user.name[0]}</AvatarFallback>
                    </Avatar>
                    <div>
                      {(item as any)._authorId ? (
                        <Link
                          href={`/user/${(item as any)._authorId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-sm font-medium underline-offset-4 hover:underline"
                        >
                          {item.user.name}
                        </Link>
                      ) : (
                        <p className="text-sm font-medium">{item.user.name}</p>
                      )}
                      {item.user.username && <p className="text-xs opacity-80">{item.user.username}</p>}
                    </div>
                  </div>

                  {(item as any)._isDeal && (item as any)._outboundUrl ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="bg-gradient-to-r from-orange-500 to-red-500 backdrop-blur-sm border-white/20 text-white hover:from-orange-600 hover:to-red-600 font-semibold shadow-lg transition-all hover:scale-105"
                      onClick={(e) => {
                        e.stopPropagation()
                        window.open(
                          `/api/affiliate/track?code=feed-${((item as any)._dealId || item.id).substring(0, 8)}&url=${encodeURIComponent((item as any)._outboundUrl)}`,
                          "_blank",
                          "noopener,noreferrer"
                        )
                      }}
                    >
                      <ExternalLink className="h-3 w-3 mr-1" />
                      View Deal
                    </Button>
                  ) : (item as any)._isDeal ? (
                    <Link href={`/promotion/${(item as any)._dealId || item.id}`}>
                      <Button
                        variant="outline"
                        size="sm"
                        className="bg-gradient-to-r from-orange-500 to-red-500 backdrop-blur-sm border-white/20 text-white hover:from-orange-600 hover:to-red-600 font-semibold shadow-lg transition-all hover:scale-105"
                      >
                        View Deal
                      </Button>
                    </Link>
                  ) : (
                    <Link href={`/event/${item.id}`} onClick={() => rememberFeedPosition(item.id)}>
                      <Button
                        variant="outline"
                        size="sm"
                        className="bg-brand min-h-[44px] rounded-full px-5 border-2 border-brand-ink text-brand-ink hover:text-brand-ink hover:brightness-95 font-semibold shadow-lg transition-all hover:scale-105"
                      >
                        {item.type === "business" ? t("discover.learnMore") : t("discover.viewTrip")}
                      </Button>
                    </Link>
                  )}
                </div>
              </div>

              {/* Side action buttons */}
              <div className="absolute right-4 bottom-1/3 flex flex-col gap-4">
                <div className="flex flex-col items-center">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={likedItems.has(item.id) ? "Unlike" : "Like"}
                    onClick={(e) => {
                      e.stopPropagation()
                      e.preventDefault()
                      console.log("[Like Debug] Like button clicked for item:", item.id)
                      handleLike(item.id)
                    }}
                    className={`h-12 w-12 rounded-full backdrop-blur-sm border-white/20 transition-all ${
                      likedItems.has(item.id)
                        ? "bg-gradient-to-br from-red-500 to-pink-500 text-white shadow-lg scale-110"
                        : "bg-black/30 text-white hover:bg-black/50"
                    }`}
                  >
                    <Heart className={`h-5 w-5 ${likedItems.has(item.id) ? "fill-current" : ""}`} />
                  </Button>
                  <span className="text-xs text-white mt-1 font-bold">{item.likes}</span>
                </div>
                <div className="flex flex-col items-center">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Comments"
                    onClick={() => setCommentsOpenFor(item.id)}
                    className="h-12 w-12 rounded-full bg-black/30 backdrop-blur-sm border-white/20 text-white hover:bg-black/50 transition-all hover:scale-110"
                  >
                    <MessageCircle className="h-5 w-5" />
                  </Button>
                  <span className="text-xs text-white mt-1 font-bold">{item.comments}</span>
                </div>
                <div className="flex flex-col items-center">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={savedItems.has(item.id) ? "Unsave" : "Save"}
                    onClick={() => handleSave(item.id)}
                    className={`h-12 w-12 rounded-full backdrop-blur-sm border-white/20 transition-all ${
                      savedItems.has(item.id)
                        ? "bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-lg scale-110"
                        : "bg-black/30 text-white hover:bg-black/50"
                    }`}
                  >
                    <Bookmark className={`h-5 w-5 ${savedItems.has(item.id) ? "fill-current" : ""}`} />
                  </Button>
                  <span className="text-xs text-white mt-1 font-bold">{item.saves + (savedItems.has(item.id) ? 1 : 0)}</span>
                </div>
                <div className="flex flex-col items-center">
                  <ShareDialog
                    itineraryId={item.id}
                    title={item.title}
                    description={item.description}
                    userId={user?.id}
                    trigger={
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Share"
                        className="h-12 w-12 rounded-full bg-black/30 backdrop-blur-sm border-white/20 text-white hover:bg-black/50 transition-all hover:scale-110"
                      >
                        <Share2 className="h-5 w-5" />
                      </Button>
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        )})}

      </div>

      {/* Scroll indicator */}
      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-col gap-1 z-10">
        {itemsToDisplay.map((_, index) => (
          <div
            key={index}
            className={`h-1 rounded-full transition-all ${
              index === currentIndex
                ? "bg-brand w-3 shadow-lg"
                : "bg-white/50 w-1.5 hover:bg-white/70"
            }`}
          />
        ))}
      </div>

      {/* Fun floating "Discover" badge */}
      <div className="absolute top-4 left-4 z-10">
        <Badge className="bg-brand border-0 text-brand-ink font-bold px-4 py-2 text-sm shadow-xl">
          <Sparkles className="h-4 w-4 mr-1" />
          {t("feed.discover")}
        </Badge>
      </div>

      {/* Inline Comments Sheet */}
      {commentsOpenFor && (
        <InlineComments
          itineraryId={commentsOpenFor}
          open={commentsOpenFor !== null}
          onOpenChange={(open) => !open && setCommentsOpenFor(null)}
          initialCommentCount={itemsToDisplay.find((item) => item.id === commentsOpenFor)?.comments || 0}
        />
      )}
    </div>
  )
}
// Force rebuild Mon Feb  9 01:12:37 UTC 2026
