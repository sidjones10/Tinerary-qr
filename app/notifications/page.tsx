"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { ArrowLeft, Search, Check } from "lucide-react"

import { AppHeader } from "@/components/app-header"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { createClient } from "@/lib/supabase/client"
import { useNotifications, requestNotificationPermission } from "@/hooks/use-notifications"

export default function NotificationsPage() {
  const [activeTab, setActiveTab] = useState("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [userId, setUserId] = useState<string | undefined>(undefined)

  // Get user ID
  useEffect(() => {
    async function getUserId() {
      const supabase = createClient()
      const {
        data: { session },
      } = await supabase.auth.getSession()
      setUserId(session?.user?.id)
    }
    getUserId()
  }, [])

  // Request browser notification permission on mount
  useEffect(() => {
    requestNotificationPermission()
  }, [])

  // Use the notifications hook with realtime updates
  const {
    notifications: allNotifications,
    unreadCount,
    loading,
    error,
    markAsRead,
    markAllAsRead: markAllAsReadHook,
  } = useNotifications(userId)

  // Filter notifications by active tab
  const notifications =
    activeTab === "all"
      ? allNotifications
      : allNotifications.filter((n) => n.type === activeTab)

  const getFilteredNotifications = () => {
    if (!searchQuery) return notifications

    const query = searchQuery.toLowerCase()
    return notifications.filter(
      (notification) =>
        notification.title.toLowerCase().includes(query) || notification.message.toLowerCase().includes(query),
    )
  }

  const filteredNotifications = getFilteredNotifications()

  const handleMarkAllAsRead = async () => {
    await markAllAsReadHook()
  }

  const handleMarkAsRead = async (notificationId: string) => {
    await markAsRead(notificationId)
  }

  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffSec = Math.floor(diffMs / 1000)
    const diffMin = Math.floor(diffSec / 60)
    const diffHour = Math.floor(diffMin / 60)
    const diffDay = Math.floor(diffHour / 24)

    if (diffSec < 60) return "just now"
    if (diffMin < 60) return `${diffMin}m ago`
    if (diffHour < 24) return `${diffHour}h ago`
    if (diffDay < 7) return `${diffDay}d ago`

    return date.toLocaleDateString()
  }

  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />

      <main className="flex-1">
        <div className="container px-4 py-6 md:py-10">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link href="/" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline">
                <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                back
              </Link>
              <h1 className="brand-heading brand-text-heading">alerts</h1>
            </div>

            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <Badge variant="default">
                  {unreadCount} unread
                </Badge>
              )}
              <Button variant="outline" size="sm" onClick={handleMarkAllAsRead} disabled={unreadCount === 0}>
                <Check className="mr-2 h-4 w-4" />
                Mark all as read
              </Button>
            </div>
          </div>

          <div className="relative mb-6">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label="search alerts"
              placeholder="search alerts"
              className="pl-10"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <Tabs defaultValue="all" value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="mb-6">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="booking_confirmation">Bookings</TabsTrigger>
              <TabsTrigger value="itinerary_rsvp">RSVPs</TabsTrigger>
              <TabsTrigger value="system_message">System</TabsTrigger>
            </TabsList>

            <TabsContent value={activeTab} className="mt-0">
              {loading ? (
                <div className="text-center py-12">
                  <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full mx-auto"></div>
                  <p className="mt-4 text-muted-foreground">loading alerts…</p>
                </div>
              ) : filteredNotifications.length === 0 ? (
                <div className="text-center py-12">
                  <h3 className="brand-heading brand-text-subheading mt-4">nothing new</h3>
                  <p className="text-muted-foreground">
                    {searchQuery ? "no alerts match your search" : "when friends answer or steal one of your trips or events, it shows up here."}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredNotifications.map((notification) => (
                    <Card
                      key={notification.id}
                      className={`cursor-pointer overflow-hidden normal-case transition-colors hover:bg-brand-tint ${!notification.is_read ? "bg-brand-tint" : ""}`}
                      onClick={() => {
                        if (!notification.is_read) {
                          handleMarkAsRead(notification.id)
                        }
                        if (notification.link_url) {
                          window.location.href = notification.link_url
                        }
                      }}
                    >
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <h3 className="font-medium">{notification.title}</h3>
                              {!notification.is_read && (
                                <Badge variant="default">
                                  New
                                </Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground mb-2">{notification.message}</p>
                            <div className="flex items-center justify-between">
                              <span className="text-xs lowercase text-muted-foreground">
                                {formatDate(notification.created_at)}
                              </span>
                              {notification.link_url && (
                                <Link
                                  href={notification.link_url}
                                  className="inline-flex min-h-[44px] items-center text-sm font-semibold lowercase text-brand-ink underline underline-offset-4"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (!notification.is_read) {
                                      handleMarkAsRead(notification.id)
                                    }
                                  }}
                                >
                                  view details
                                </Link>
                              )}
                            </div>
                          </div>

                          {!notification.is_read && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleMarkAsRead(notification.id)
                              }}
                            >
                              <Check className="mr-1 h-4 w-4" aria-hidden="true" />
                              mark as read
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  )
}
