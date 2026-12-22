import type { Metadata } from "next"

import { AboutPage } from "@/components/information/about-page"
import { CRUMBS } from "@/components/layout/navigation"
import { readAboutContent } from "@/lib/content"
import { informationMetadata } from "@/lib/information-metadata"

export async function generateMetadata(): Promise<Metadata> {
  return informationMetadata(await readAboutContent(), CRUMBS.about.path)
}

export default function AboutRoute() {
  return <AboutPage />
}
