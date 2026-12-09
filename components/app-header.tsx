"use client"

import { StartLink } from "@/components/start/start-link"
import { useState, useEffect } from "react"
import type { User as SupabaseUser } from "@supabase/supabase-js"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Bell, Menu, Search, X, User, Settings, LogOut, PlusCircle, Crown, Store, MessageCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { MobileNav } from "@/components/mobile-nav"
import { NotificationBell } from "@/components/notification-bell"
import { cn } from "@/lib/utils"
import { PHASE_2_ENABLED } from "@/lib/phase2"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { createClient } from "@/lib/supabase/client"
import { useTranslation } from "react-i18next"

export function AppHeader() {
  const [showSearch, setShowSearch] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [user, setUser] = useState<SupabaseUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [accountType, setAccountType] = useState<string>("standard")
  const router = useRouter()
  const { t } = useTranslation()

  const supabase = createClient()

  useEffect(() => {
    // Check if user is logged in
    const checkUser = async () => {
      setIsLoading(true)
      try {
        // Get the session from Supabase
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession()

        if (error) {
          console.error("Error checking auth:", error)
          setUser(null)
        } else {
          setUser(session?.user || null)

          // Fetch business preferences to determine account type
          if (session?.user) {
            const { data: prefs } = await supabase
              .from("user_preferences")
              .select("business_preferences")
              .eq("user_id", session.user.id)
              .single()

            if (prefs?.business_preferences?.isBusinessMode && prefs.business_preferences.selectedType) {
              setAccountType(prefs.business_preferences.selectedType)
            } else {
              setAccountType("standard")
            }
          }
        }
      } catch (error) {
        console.error("Error checking auth:", error)
        setUser(null)
      } finally {
        setIsLoading(false)
      }
    }

    checkUser()

    // Subscribe to auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null)
    })

    return () => {
      subscription?.unsubscribe()
    }
  }, [])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (searchQuery.trim()) {
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`)
      setShowSearch(false)
    }
  }

  const handleProfileClick = () => {
    if (!user && !isLoading) {
      router.push("/auth")
    }
  }

  const handleSignOut = async () => {
    try {
      const response = await fetch("/api/auth/signout", { method: "POST" })
      if (response.ok) {
        router.push("/auth")
        router.refresh()
      }
    } catch (error) {
      console.error("Sign out error:", error)
    }
  }

  return (
    <header className="sticky top-0 z-50 w-full backdrop-blur-md bg-white/40 dark:bg-black/40 supports-[backdrop-filter]:bg-white/20 dark:supports-[backdrop-filter]:bg-black/20">
      <div className="container flex h-14 items-center">
        <div className="mr-4 hidden md:flex">
          <Link href="/" className="mr-6 flex items-center space-x-2">
            <span className="font-bold text-xl text-gray-800 dark:text-orange-100">Tinerary</span>
          </Link>
          <nav className="flex items-center space-x-6 text-sm font-medium">
            <Link href="/" className="transition-colors hover:text-foreground/80">
              {t("nav.home")}
            </Link>
            <Link href="/saved" className="transition-colors hover:text-foreground/80">
              {t("header.saved")}
            </Link>
            <Link href="/liked" className="transition-colors hover:text-foreground/80">
              {t("header.liked")}
            </Link>
            <Link href="/explore" className="transition-colors hover:text-foreground/80">
              {t("header.explore", "Explore")}
            </Link>
            <Link href="/notifications" className="transition-colors hover:text-foreground/80">
              {t("header.notifications")}
            </Link>
          </nav>
        </div>

        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="mr-2 md:hidden bg-white/50 dark:bg-white/10">
              <Menu className="h-5 w-5" />
              <span className="sr-only">Toggle menu</span>
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="pr-0">
            <MobileNav />
          </SheetContent>
        </Sheet>

        <Link href="/" className="mr-6 flex items-center md:hidden">
          <span className="font-bold text-xl text-gray-800 dark:text-orange-100">Tinerary</span>
        </Link>

        <div className={cn("flex items-center ml-auto", showSearch ? "w-full md:w-auto justify-between" : "")}>
          {showSearch ? (
            <>
              <form onSubmit={handleSearch} className="relative w-full md:w-auto max-w-sm">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder={t("header.searchPlaceholder")}
                  className="w-full pl-8 md:w-[300px] rounded-full bg-white/70 dark:bg-white/10 dark:text-foreground"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoFocus
                />
                <Button type="submit" className="sr-only">
                  Search
                </Button>
              </form>
              <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setShowSearch(false)} aria-label="Close search">
                <X className="h-5 w-5" />
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="icon" className="mr-2" onClick={() => setShowSearch(true)}>
                <Search className="h-5 w-5" />
                <span className="sr-only">Search</span>
              </Button>
              <NotificationBell />
              {/* Icon over label on phones, where a side-by-side label does not fit. */}
              <Button
                variant="ghost"
                className="mr-1 h-auto min-h-[44px] flex-col gap-0 px-1.5 py-1 sm:mr-2 sm:flex-row sm:gap-1.5 sm:px-2"
                asChild
              >
                <StartLink>
                  <PlusCircle className="h-5 w-5" aria-hidden="true" />
                  <span className="max-w-[54px] whitespace-normal text-center text-[10px] font-medium leading-[11px] sm:max-w-none sm:whitespace-nowrap sm:text-sm sm:leading-5">
                    {t("nav.create")}
                  </span>
                </StartLink>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Avatar className="h-8 w-8 cursor-pointer" onClick={handleProfileClick}>
                    <AvatarImage src={user?.user_metadata?.avatar_url || undefined} alt="@user" />
                    <AvatarFallback>{user ? user.email?.charAt(0).toUpperCase() || "U" : "U"}</AvatarFallback>
                  </Avatar>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{t("header.myAccount")}</DropdownMenuLabel>
                  <DropdownMenuItem asChild>
                    <Link href="/profile" className="flex items-center">
                      <User className="mr-2 h-4 w-4" />
                      {t("nav.profile")}
                    </Link>
                  </DropdownMenuItem>
                  {PHASE_2_ENABLED && accountType === "creator" && (
                    <DropdownMenuItem asChild>
                      <Link href="/creator" className="flex items-center">
                        <Crown className="mr-2 h-4 w-4" />
                        Creator Hub
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {PHASE_2_ENABLED && accountType === "business" && (
                    <DropdownMenuItem asChild>
                      <Link href="/business-profile" className="flex items-center">
                        <Store className="mr-2 h-4 w-4" />
                        Business Profile
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link href="/messages" className="flex items-center">
                      <MessageCircle className="mr-2 h-4 w-4" />
                      Messages
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings" className="flex items-center">
                      <Settings className="mr-2 h-4 w-4" />
                      {t("nav.settings")}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleSignOut} className="flex items-center text-red-500 cursor-pointer">
                    <LogOut className="mr-2 h-4 w-4" />
                    {t("header.signOut")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
