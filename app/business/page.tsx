"use client"

import Link from "next/link"
import { ArrowLeft, Check, X, BarChart3, Megaphone, Users, Zap, Building2, Sparkles, Tag, CalendarRange, Crown } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { AppHeader } from "@/components/app-header"
import { BUSINESS_TIERS, MENTION_HIGHLIGHTS, ENTERPRISE_FEATURE_COMPARISON } from "@/lib/tiers"

export default function BusinessPage() {
  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />

      <main className="flex-1">
        <div className="container px-4 py-6 md:py-10">
          <Link href="/settings?section=business" className="mb-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Business Settings
          </Link>

          {/* Hero */}
          <div className="text-center mb-14 bg-brand-soft rounded-3xl py-10 px-6">
            <div className="size-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-5">
              <Building2 className="size-8 text-primary" />
            </div>
            <h1 className="brand-heading brand-text-title mb-3">Business Plans</h1>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              List promotions, reach travelers, and grow your business on the platform where people plan their next adventure.
            </p>
          </div>

          {/* Business Tier Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto mb-16">
            {BUSINESS_TIERS.map((tier) => (
              <div
                key={tier.slug}
                className={`rounded-2xl border overflow-hidden transition-all duration-300 ${
                  tier.highlighted
                    ? "shadow-xl ring-2 ring-primary/30 shadow-primary/10"
                    : "border-border hover:shadow-lg"
                }`}
              >
                {/* Gradient top accent */}
                <div className={`h-1 ${
                  tier.slug === "enterprise"
                    ? "bg-brand-soft"
                    : tier.highlighted
                    ? "bg-brand-soft"
                    : "bg-brand-soft"
                }`} />
                <div className={`${tier.highlighted ? "bg-primary" : tier.slug === "enterprise" ? "bg-brand-ink" : "bg-brand-ink"} px-5 py-5 text-center relative`}>
                  {tier.highlighted && (
                    <Badge className="absolute top-2 right-2 bg-brand-tint text-brand-ink border-0 text-xs animate-pulse">
                      Most Popular
                    </Badge>
                  )}
                  {tier.slug === "enterprise" && (
                    <Badge className="absolute top-2 right-2 bg-brand-tint text-primary border-0 text-xs">
                      <Crown className="size-3 mr-1" /> Premium
                    </Badge>
                  )}
                  <p className="text-xs font-bold tracking-widest text-primary-foreground ">
                    {tier.name}
                  </p>
                  <p className="text-3xl font-bold text-primary-foreground mt-1">${tier.price}</p>
                  <p className="text-xs text-primary-foreground/80">/{tier.priceSuffix}</p>
                </div>
                <div className="p-5 flex flex-col gap-2.5 bg-card">
                  {tier.features.map((feature) => (
                    <div key={feature} className="flex items-start gap-2">
                      <Check className="size-4 text-primary shrink-0 mt-0.5" />
                      <span className="text-xs text-foreground leading-relaxed">{feature}</span>
                    </div>
                  ))}
                  <Button
                    className={`w-full mt-4 ${tier.highlighted ? "" : ""}`}
                    variant={tier.highlighted ? "default" : "outline"}
                    asChild
                  >
                    <Link href={`/settings?section=business&tier=${tier.slug}`}>
                      Get Started
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Why Tinerary */}
          <div className="max-w-4xl mx-auto mb-16">
            <h2 className="text-2xl font-bold text-center mb-8">Why advertise on Tinerary?</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  icon: <Users className="size-6 text-primary" />,
                  bgColor: "bg-primary/10",
                  accentColor: "border-t-primary",
                  title: "Reach travelers",
                  description: "Your promotions appear when people are actively planning trips to your area.",
                },
                {
                  icon: <Megaphone className="size-6 text-primary" />,
                  bgColor: "bg-brand-tint",
                  accentColor: "border-t-brand-line",
                  title: "Organic mentions",
                  description: "When users mention your business in trips, highlight it with your branding.",
                },
                {
                  icon: <BarChart3 className="size-6 text-primary" />,
                  bgColor: "bg-brand-tint",
                  accentColor: "border-t-brand-line",
                  title: "Real analytics",
                  description: "Track views, clicks, saves, and bookings with performance reports.",
                },
                {
                  icon: <Zap className="size-6 text-primary" />,
                  bgColor: "bg-brand-ink",
                  accentColor: "border-t-brand-ink",
                  title: "Booking integration",
                  description: "Let travelers book directly from your listing without leaving the platform.",
                },
              ].map((item, i) => (
                <Card key={i} className={`text-center border-border border-t-2 ${item.accentColor} transition-all duration-300`}>
                  <CardContent className="pt-6">
                    <div className={`size-14 rounded-2xl ${item.bgColor} flex items-center justify-center mx-auto mb-4`}>
                      {item.icon}
                    </div>
                    <h3 className="font-semibold mb-1">{item.title}</h3>
                    <p className="text-sm text-muted-foreground">{item.description}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>

          {/* Mention Highlights */}
          <div className="max-w-4xl mx-auto mb-16">
            <h2 className="text-2xl font-bold text-center mb-2">Organic Mention Highlights</h2>
            <p className="text-center text-muted-foreground mb-8 max-w-xl mx-auto">
              When a user mentions your business in a public trip, pay to highlight it with your logo, a booking link, and a special offer.
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {MENTION_HIGHLIGHTS.map((h, i) => {
                const icons = [Tag, Sparkles, CalendarRange, Crown]
                const Icon = icons[i]
                return (
                  <div
                    key={h.name}
                    className="flex flex-col items-center p-5 rounded-2xl bg-muted text-center border border-border transition-all duration-300"
                  >
                    <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center mb-3">
                      <Icon className="size-5 text-primary" />
                    </div>
                    <p className="text-2xl font-bold">${h.price}</p>
                    <p className="text-sm font-semibold text-foreground mt-1">{h.name}</p>
                    <p className="text-xs text-muted-foreground mt-1">{h.duration}</p>
                    <div className="w-full h-px bg-border my-3" />
                    <p className="text-xs text-muted-foreground leading-relaxed">{h.includes}</p>
                  </div>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground text-center mt-4">
              Premium subscribers get 5 highlights/month included. Enterprise subscribers get unlimited.
            </p>
          </div>

          {/* Feature comparison table */}
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold text-center mb-8">Compare Plans</h2>
            <Card className="border-border overflow-hidden">
              <CardContent className="pt-0 px-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-brand-ink">
                        <th className="text-left py-3 px-4 font-medium text-primary-foreground">Feature</th>
                        {BUSINESS_TIERS.map((t) => (
                          <th key={t.slug} className="text-center py-3 px-4 font-medium text-primary-foreground">
                            {t.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {ENTERPRISE_FEATURE_COMPARISON.map((row, i) => (
                        <tr key={i} className="border-b last:border-b-0 even:bg-muted/50 hover:bg-muted/70 transition-colors">
                          <td className="py-3 px-4 font-medium text-foreground">{row.feature}</td>
                          {[row.basic, row.premium, row.enterprise].map((val, j) => (
                            <td key={j} className="py-3 px-4 text-center">
                              {val === "Yes" || val === "✓" ? (
                                <Check className="size-4 text-primary mx-auto" />
                              ) : val === "No" || val === "✗" || val === "—" ? (
                                <X className="size-4 text-muted-foreground/40 mx-auto" />
                              ) : (
                                <span className={j === 2 ? "font-medium text-foreground" : j === 1 ? "text-foreground" : "text-muted-foreground"}>
                                  {val}
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      <footer className="bg-muted/50 py-8 mt-12">
        <div className="container mx-auto px-4 text-center">
          <div className="flex justify-center gap-4 mb-4">
            <Link href="/terms" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline underline-offset-4">
              Terms of Service
            </Link>
            <span className="text-muted-foreground/40">|</span>
            <Link href="/privacy" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline underline-offset-4">
              Privacy Policy
            </Link>
          </div>
          <p className="text-muted-foreground">&copy; {new Date().getFullYear()} Tinerary. All rights reserved.</p>
        </div>
      </footer>
    </div>
  )
}
