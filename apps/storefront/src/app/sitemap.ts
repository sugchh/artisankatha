import type { MetadataRoute } from "next"

import { readShownCategories } from "@/lib/data/category"
import { readListedPieces } from "@/lib/data/pieces"
import { env } from "@/lib/env"
import { sitemapFor } from "@/lib/seo/sitemap"

// The one sitemap. Tens of pieces fit in one file, so there is no generateSitemaps. Its reads wait
// for a request first, so `next build` never asks Medusa, then read the shop's cached pages and the
// cached categories: a warm request costs Medusa nothing, and Admin's change drops it with the
// catalogue's tag, as it drops every catalogue page (ADR 0104, ADR 0110).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pieces, categories] = await Promise.all([readListedPieces(), readShownCategories()])
  return sitemapFor(env().public.siteUrl, {
    pieces,
    categories: [...categories].map((handle) => ({ handle })),
  })
}
