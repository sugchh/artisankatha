import type { MetadataRoute } from "next"

import { env } from "@/lib/env"
import { robotsFor } from "@/lib/seo/sitemap"

// The robots file reads the site's address and nothing from Medusa, so `next build` writes it once,
// as it writes a page's fixed metadata.
export default function robots(): MetadataRoute.Robots {
  return robotsFor(env().public.siteUrl)
}
