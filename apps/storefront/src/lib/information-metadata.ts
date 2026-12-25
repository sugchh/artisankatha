import type { Metadata } from "next"

/**
 * An information page's title and description for a search engine, at its own address. The lead is
 * plain text: a content file's has its settings written out already (plainText).
 */
export function informationMetadata(
  { title, lead }: Readonly<{ title: string; lead: string }>,
  path: string
): Metadata {
  return {
    title,
    description: lead,
    alternates: { canonical: path },
    robots: { index: true, follow: true },
  }
}
