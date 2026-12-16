import type { Metadata } from "next"

import { plainText } from "@/lib/business-settings"

/** An information page's title and description for a search engine, at its own address. */
export function informationMetadata(
  { title, lead }: Readonly<{ title: string; lead: string }>,
  path: string
): Metadata {
  return {
    title,
    description: plainText(lead),
    alternates: { canonical: path },
    robots: { index: true, follow: true },
  }
}
