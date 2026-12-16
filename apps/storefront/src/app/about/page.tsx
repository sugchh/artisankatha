import type { Metadata } from "next"

import { AboutPage } from "@/components/information/about-page"
import { CRUMBS } from "@/components/layout/navigation"
import { readAboutContent } from "@/lib/content"
import { informationMetadata } from "@/lib/information-metadata"

export async function generateMetadata(): Promise<Metadata> {
  return informationMetadata(await readAboutContent(), CRUMBS.about.path)
}

// Nothing of this page shows before its read of the stall answers, so it may block (ADR 0048).
export const instant = false

export default function AboutRoute() {
  return <AboutPage />
}
