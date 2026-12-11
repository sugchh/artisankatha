import type { MetadataRoute } from "next"

import { readShownCategories } from "@/lib/data/category"
import { readStallHandles } from "@/lib/data/pieces"
import { env } from "@/lib/env"
import { sitemapFor } from "@/lib/seo/sitemap"

// The one sitemap. Tens of pieces fit in one file, so there is no generateSitemaps. Its reads wait
// for a request first, so `next build` never asks Medusa, then read the cached stall and the cached
// categories: a warm request costs Medusa nothing, and Admin's change drops it with the
// catalogue's tag, as it drops every catalogue page (ADR 0104).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pieces, categories] = await Promise.all([readStallHandles(), readShownCategories()])
  return sitemapFor(env().public.siteUrl, {
    pieces: pieces.map((handle) => ({ handle })),
    categories: [...categories].map((handle) => ({ handle })),
  })
}
