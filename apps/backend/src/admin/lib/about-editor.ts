import {
  ABOUT_PHOTOGRAPHS,
  ABOUT_RELEASE_WORDS,
  type About,
  type AboutPhotograph,
  type AboutVersionsDTO,
  type AboutWords,
} from "@artisankatha/shared"
import { useQuery } from "@tanstack/react-query"
import { useMemo } from "react"

import { sdk } from "./sdk"

// The About editor's state (ADR 0175): the page it shows, read from the saved versions that
// GET /admin/pages/about answers, and whether that read failed.

const ROUTE = "/admin/pages/about"
const QUERY_KEY = ["about"]

/** About as the editor holds it: every place's words, and the six frames in their order. */
export type EditedAbout = Readonly<{
  words: AboutWords
  /** A frame with no photograph yet is null. */
  photographs: readonly (AboutPhotograph | null)[]
}>

/** What the editor opens on: the live version, or the release's words and six empty frames. */
const openingOn = (live: About | undefined): EditedAbout =>
  live ?? {
    words: ABOUT_RELEASE_WORDS,
    photographs: Array.from({ length: ABOUT_PHOTOGRAPHS }, () => null),
  }

export function useAboutEditor() {
  const { data, isFetching, errorUpdateCount, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => sdk.client.fetch<AboutVersionsDTO>(ROUTE),
  })
  const about = useMemo(() => data && openingOn(data.versions[0]?.content), [data])
  return {
    /** The page as the editor shows it, once it has loaded. */
    about,
    /** The page didn't load. It stays so while the editor tries again, until it does. */
    failed: !about && errorUpdateCount > 0,
    trying: isFetching,
    tryAgain: () => void refetch(),
  }
}
