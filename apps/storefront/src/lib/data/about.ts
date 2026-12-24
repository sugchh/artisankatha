import {
  ABOUT_RELEASE_WORDS,
  CACHE_TAGS,
  LiveAboutResponse,
  type AboutPhotograph,
  type AboutWords,
} from "@artisankatha/shared"
import { cacheLife, cacheTag } from "next/cache"

import { env } from "@/lib/env"
import { readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/** What About shows: its words, and the saved version's six photographs or none. */
type AboutContent = Readonly<{ words: AboutWords; photographs: readonly AboutPhotograph[] }>

/**
 * About as it stands (ADR 0175): the live saved version, or the release's words with no photographs
 * before the first save and when Medusa doesn't answer. It waits for no request, so Next.js writes
 * the page to disk as HTML, and a save draws it again by dropping the tag.
 *
 * A saved version is kept until then, and for an hour at most, as the catalogue is: so a save that the
 * storefront never heard of, or a database put back to an earlier time, shows within the hour. The
 * release's words are kept for a minute wherever they come from, so the page finds the saved version
 * by itself after a release and after a backend that was away. A build is one of those places: it never asks Medusa, so no page of an image holds what some
 * backend on the building machine had saved.
 */
export async function readAbout(): Promise<AboutContent> {
  "use cache"
  cacheTag(CACHE_TAGS.about)
  const saved = env().phase === "build" ? null : await readSaved()
  if (saved) {
    cacheLife("hours")
    return saved
  }
  cacheLife("minutes")
  return { words: ABOUT_RELEASE_WORDS, photographs: [] }
}

/** The live saved version, or null when there is none or the read fails. */
async function readSaved(): Promise<AboutContent | null> {
  try {
    return (await readStore(LiveAboutResponse, storePath`/store/pages/about`)).about
  } catch (error) {
    reportFailure("about_read_failed", error)
    return null
  }
}
