import type { Metadata } from "next"

import { HelpPage } from "@/components/information/help-page"
import { CRUMBS } from "@/components/layout/navigation"
import { readHelpContent } from "@/lib/content"
import { informationMetadata } from "@/lib/information-metadata"

export async function generateMetadata(): Promise<Metadata> {
  return informationMetadata(await readHelpContent(), CRUMBS.help.path)
}

export default function HelpRoute() {
  return <HelpPage />
}
