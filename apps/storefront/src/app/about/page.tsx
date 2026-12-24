import type { Metadata } from "next"

import { AboutPage } from "@/components/information/about-page"
import { CRUMBS } from "@/components/layout/navigation"
import { readAbout } from "@/lib/data/about"
import { informationMetadata } from "@/lib/information-metadata"

export async function generateMetadata(): Promise<Metadata> {
  const { words } = await readAbout()
  return informationMetadata(words, CRUMBS.about.path)
}

export default function AboutRoute() {
  return <AboutPage />
}
