import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  title: { default: "ArtisanKatha", template: "%s | ArtisanKatha" },
  description:
    "Indian craft pieces, each listed with its craft, its place and what you'll receive.",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}
