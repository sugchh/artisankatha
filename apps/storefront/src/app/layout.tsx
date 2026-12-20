import type { Metadata } from "next"
import type { ReactNode } from "react"

import { chalk, ui } from "./fonts"
import "./theme.css"

import { AnnouncementBar } from "@/components/layout/announcement-bar"
import { SiteFooter } from "@/components/layout/site-footer"
import { SiteHeader } from "@/components/layout/site-header"
import { SkipLink } from "@/components/layout/skip-link"
import { beaconLoader } from "@/lib/analytics"
import { env } from "@/lib/env"
import { HOLD_BAR_SLOT } from "@/lib/layout"

export const metadata: Metadata = {
  // A page names its canonical as a path, and Next.js writes it on the site's own origin.
  metadataBase: new URL(env().public.siteUrl),
  title: { default: "ArtisanKatha", template: "%s | ArtisanKatha" },
  description:
    "Indian craft pieces, each listed with its craft, its place and what you'll receive.",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  const beaconToken = env().public.cfBeaconToken
  return (
    <html lang="en-IN" className={`${ui.variable} ${chalk.variable}`}>
      {/* The bar, the header and the footer read from here which page is shown: the checkout, an
          error page, or one that covers a phone's screen (lib/layout.ts). */}
      <body className="group/page">
        <SkipLink />
        <AnnouncementBar />
        {/* The hold bar's slot, empty but while a payment hold runs at the checkout, whose island
            draws the bar into it (hold-countdown.tsx). */}
        <div id={HOLD_BAR_SLOT} className="contents" />
        <SiteHeader />
        {/* The skip link's target. A screen magnifier follows focus, so the landmark takes it. */}
        <main id="content" tabIndex={-1} className="min-h-svh">
          {children}
        </main>
        <SiteFooter />
        {/* The visitor count, in a build that has its token (lib/analytics.ts). */}
        {beaconToken && <script>{beaconLoader(beaconToken)}</script>}
      </body>
    </html>
  )
}
