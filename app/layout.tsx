import type React from "react"
import { SwipeBack } from "@/components/discover/swipe-back"
import "@/app/globals.css"
import type { Metadata, Viewport } from "next"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toaster"
import { AuthProvider } from "@/providers/auth-provider"
import { ConsentProvider } from "@/providers/consent-provider"
import { OnboardingWrapper } from "@/components/onboarding-wrapper"
import { NameGate } from "@/components/name-gate"
import { KeepAccountNotice } from "@/components/keep-account-notice"
import { WaitingNotice } from "@/components/waiting-notice"
import { PasswordOffer } from "@/components/password-offer"
import { GlobalErrorHandler } from "@/components/global-error-handler"
import { I18nProvider } from "@/providers/i18n-provider"
import { PWARegister } from "@/components/pwa-register"
import { getCanonicalSiteUrl } from "@/lib/site-url"
import { BRAND_THEME_COLOR } from "@/lib/brand"

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // No maximumScale / userScalable: visitors must be able to pinch-zoom.
  themeColor: BRAND_THEME_COLOR,
}

/** The fallback for any page that sets no description of its own. */
const SITE_DESCRIPTION =
  "your trip deserves to leave the group chat. one link for the plan, your people, and who is actually in. or steal a trip someone already planned."

export const metadata: Metadata = {
  // Required for relative OG/Twitter image URLs to resolve to absolute ones.
  metadataBase: new URL(getCanonicalSiteUrl()),
  title: {
    default: "Tinerary",
    // Per-itinerary pages set just their title; this frames it.
    template: "%s · Tinerary",
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    title: "Tinerary",
    description: SITE_DESCRIPTION,
    url: "/",
    siteName: "Tinerary",
    type: "website",
    images: [{ url: "/icons/icon-512x512.png", alt: "Tinerary" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Tinerary",
    description: SITE_DESCRIPTION,
    images: ["/icons/icon-512x512.png"],
  },
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Tinerary',
  },
  formatDetection: {
    telephone: false,
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Google Fonts: the brand pair (Space Grotesk, Inter) and the customizable itinerary fonts */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Inter:wght@400;500;600&family=Anton&family=Archivo+Black&family=Cormorant+Garamond:wght@400;500;600;700&family=Dancing+Script:wght@400;700&family=Pacifico&family=Playfair+Display:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body className="font-sans" suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" disableTransitionOnChange>
          <AuthProvider>
            <I18nProvider>
              <GlobalErrorHandler>
                <ConsentProvider>
                  <KeepAccountNotice everywhere />
                  <WaitingNotice />
                  <OnboardingWrapper>
                    {children}
                  </OnboardingWrapper>
                  <NameGate />
                  <SwipeBack />
                  <PasswordOffer />
                </ConsentProvider>
              </GlobalErrorHandler>
              <Toaster />
            </I18nProvider>
          </AuthProvider>
        </ThemeProvider>
        <PWARegister />
      </body>
    </html>
  )
}
