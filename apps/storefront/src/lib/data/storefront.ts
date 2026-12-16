import {
  CACHE_TAGS,
  StorefrontResponse,
  pauseNotice,
  type StorefrontDTO,
} from "@artisankatha/shared"
import { cacheLife, cacheTag } from "next/cache"
import { connection } from "next/server"

import { storeToday } from "@/lib/data/pieces"
import { readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/**
 * The store's own record as the shop's pages need it, one cached entry for every shopper. A change
 * to the store in Admin drops its tag, so a pause shows at the next request (ADR 0051).
 */
async function readStorefront(): Promise<StorefrontDTO> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.settings)
  return readStore(StorefrontResponse, storePath`/store/storefront`)
}

/**
 * The pause notice for the page being drawn, or null while ordering is open. It waits for a request
 * first, since the day ordering reopens is weighed against today's, and Next.js refuses a page that
 * reads the clock before anything on it has waited for one. A read that fails shows no
 * pause and logs its label: the backend refuses an order while it is paused, whatever a page shows.
 */
export async function readPauseNotice(): Promise<string | null> {
  await connection()
  try {
    const { store } = await readStorefront()
    return pauseNotice(store, storeToday())
  } catch (error) {
    reportFailure("storefront_read_failed", error)
    return null
  }
}

/**
 * The pause notice at a press, read from the backend past the cache, so a missed drop of the tag
 * can't leave a press open. A read that fails throws, and the press refuses.
 */
export async function readPauseAtPress(): Promise<string | null> {
  const { store } = await readStore(StorefrontResponse, storePath`/store/storefront`)
  return pauseNotice(store, storeToday())
}
