import type { Metadata } from "next"

import { HelpPage } from "@/components/information/help-page"
import { CRUMBS } from "@/components/layout/navigation"
import { plainText } from "@/lib/business-settings"
import { readHelpContent } from "@/lib/content"
import { informationMetadata } from "@/lib/information-metadata"

export async function generateMetadata(): Promise<Metadata> {
  const { title, lead } = await readHelpContent()
  return informationMetadata({ title, lead: plainText(lead) }, CRUMBS.help.path)
}

export default function HelpRoute() {
  return <HelpPage />
}
