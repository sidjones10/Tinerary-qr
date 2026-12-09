"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { TripCard } from "@/components/trip-card"
import { followSignupHref, getAuthorProfile, type AuthorProfile } from "@/lib/author-profile"

/**
 * An author's public page: name, bio and the trips they have published.
 * Anyone can read it. Following needs an account, so the button here sends a
 * guest to sign up and brings them back.
 */
export function PublicProfile({ userId }: { userId: string }) {
  const [profile, setProfile] = useState<AuthorProfile | null | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    getAuthorProfile(userId)
      .then((result) => !cancelled && setProfile(result))
      .catch(() => !cancelled && setProfile(null))
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    if (profile) document.title = `${profile.name} | Tinerary`
  }, [profile])

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-6">
        {profile === undefined && (
          <p role="status" className="py-16 text-center text-brand-muted">
            Loading profile…
          </p>
        )}

        {profile === null && (
          <div className="brand-card-flat mx-auto mt-8 max-w-xl p-8 text-center">
            <h1 className="brand-heading text-3xl">We can’t find that author</h1>
            <p className="mt-2 text-brand-muted">The profile may be private or no longer here.</p>
            <Link href="/discover" className="btn-brand mt-5">
              Browse trips
            </Link>
          </div>
        )}

        {profile && (
          <>
            <section className="bg-brand-soft flex flex-col gap-5 rounded-3xl border-2 border-brand-ink p-6 sm:flex-row sm:items-center sm:p-8">
              <Avatar className="h-20 w-20 border-2 border-brand-ink">
                {profile.avatarUrl && <AvatarImage src={profile.avatarUrl} alt="" />}
                <AvatarFallback className="bg-white font-display text-2xl font-bold">
                  {profile.name[0]?.toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="brand-eyebrow">Author</p>
                <h1 className="brand-heading normal-case break-words text-3xl sm:text-4xl">{profile.name}</h1>
                {profile.username && <p className="mt-1 text-brand-muted">@{profile.username}</p>}
                {profile.bio && <p className="mt-3 max-w-prose whitespace-pre-line text-base">{profile.bio}</p>}
                <p className="mt-3 text-sm text-brand-muted">
                  {profile.followers} {profile.followers === 1 ? "follower" : "followers"} · {profile.trips.length}{" "}
                  published {profile.trips.length === 1 ? "trip" : "trips"}
                </p>
              </div>
              <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
                <Link href={followSignupHref(profile.id)} className="btn-brand">
                  Follow
                </Link>
                <p className="text-center text-xs text-brand-muted sm:text-right">Sign up free to follow.</p>
              </div>
            </section>

            <h2 className="brand-heading mt-10 text-2xl">Published trips</h2>
            {!profile.visible ? (
              <p className="mt-3 text-brand-muted">This author keeps their trips private.</p>
            ) : profile.trips.length === 0 ? (
              <p className="mt-3 text-brand-muted">Nothing published yet.</p>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {profile.trips.map((trip) => (
                  <TripCard key={trip.id} trip={trip} />
                ))}
              </div>
            )}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
