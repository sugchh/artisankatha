import {
  ABOUT_PHOTOGRAPH_COUNT,
  ABOUT_PLACES,
  ABOUT_RELEASE_WORDS,
  AboutV1,
  type About,
  type AboutPhotograph,
  type AboutPlace,
  type AboutVersionAnswer,
  type AboutVersionsDTO,
  type AboutWords,
} from "@artisankatha/shared"
import { toast } from "@medusajs/ui"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { reasonOf, useAdminMutation } from "./mutation"
import { sdk } from "./sdk"

// The About editor's state (ADR 0175): the page it shows, read from the saved versions that
// GET /admin/pages/about answers, what the operator changed since, and the one save of it all.

const ROUTE = "/admin/pages/about"
const QUERY_KEY = ["about"]
/** The read of the saved versions, which the editor opens on and its drawer lists. */
const SAVED_VERSIONS = {
  queryKey: QUERY_KEY,
  queryFn: () => sdk.client.fetch<AboutVersionsDTO>(ROUTE),
}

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
    photographs: Array.from({ length: ABOUT_PHOTOGRAPH_COUNT }, () => null),
  }

/** Whether two pages say the same and show the same photographs. */
const isSame = (one: EditedAbout, other: EditedAbout) =>
  (Object.keys(ABOUT_PLACES) as AboutPlace[]).every(
    (place) => one.words[place] === other.words[place]
  ) &&
  one.photographs.every((photograph, at) => {
    const twin = other.photographs[at]
    return photograph?.url === twin?.url && photograph?.alt === twin?.alt
  })

/** The id of a place's words on the page. */
export const wordsId = (place: AboutPlace) => `about-${place}`
/** The id of a photograph's frame on the page, the first of the six at 0. */
export const photographId = (at: number) => `about-photograph-${at}`

/** Something that stops a save: the operator's sentence, and the id of the element to go to. */
type Problem = Readonly<{ sentence: string; elementId: string }>

/** Stands in an empty frame while the schema reads the rest of the page. */
const ANY_PHOTOGRAPH: AboutPhotograph = { url: "https://example.com/", alt: "Any photograph" }

const listed = new Intl.ListFormat("en-GB")

/** All that stops a save of this page, as the save's own schema says it, and the frames still empty. */
function problemsOf({ words, photographs }: EditedAbout): Problem[] {
  const { error } = AboutV1.safeParse({
    words,
    photographs: photographs.map((photograph) => photograph ?? ANY_PHOTOGRAPH),
  })
  const problems = (error?.issues ?? []).map(({ message, path: [part, which] }): Problem => ({
    sentence: message,
    elementId: part === "words" ? wordsId(which as AboutPlace) : photographId(which as number),
  }))
  const empty = photographs.flatMap((photograph, at) => (photograph ? [] : [at]))
  if (empty.length === 0) return problems
  const numbers = listed.format(empty.map((at) => `${at + 1}`))
  const missing =
    empty.length === 1 ? `Photograph ${numbers} is missing.` : `Photographs ${numbers} are missing.`
  return [...problems, { sentence: missing, elementId: photographId(empty[0]) }]
}

/**
 * The saved versions as the drawer lists them, newest first, so the first is the live one. It reads
 * them again when it opens, and when the operator comes back from another tab, where one may be saved.
 */
export function useSavedVersions(): AboutVersionsDTO["versions"] {
  const { data } = useQuery({
    ...SAVED_VERSIONS,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  })
  return data?.versions ?? []
}

/**
 * What the editor loads a photograph from: its 480 px copy's address, or its own on a store that makes
 * no copies (AboutVersionsDTO). It is there once the page is drawn, so nothing is read again for it.
 */
export function useSmallCopy(): (photograph: AboutPhotograph) => string {
  const { data } = useQuery({ ...SAVED_VERSIONS, refetchOnMount: false })
  return ({ url }) => (data?.small_copies_at ?? "") + url
}

/** Where the browser keeps the id of the version that the storefront wasn't told of, and since when. */
const UNTOLD = "artisankatha-about-untold"
/** How long the storefront can show the version before: it asks for the live one within the hour. */
const HOUR = 60 * 60_000

const keepUntold = (id: string | null) =>
  id ? localStorage.setItem(UNTOLD, `${id} ${Date.now()}`) : localStorage.removeItem(UNTOLD)

function keptUntold(): string | null {
  const [id, since] = localStorage.getItem(UNTOLD)?.split(" ") ?? []
  return id && Date.now() - Number(since) < HOUR ? id : null
}

/**
 * What the operator reads when a save fails and nobody said why. On the live store that is also how
 * the end of Cloudflare's own sign-in to Admin looks to the browser.
 */
const NO_REASON =
  "The About page didn't save. Try again in a minute. If it still doesn't, sign in to Admin again in another tab."

export function useAboutEditor() {
  const queryClient = useQueryClient()
  const { data, isFetching, errorUpdateCount, refetch } = useQuery(SAVED_VERSIONS)
  // The page as the operator changed it stands beside the one that was read, which may be read again
  // at any time. It is null while nothing is changed.
  const [edited, setEdited] = useState<EditedAbout | null>(null)
  /**
   * The id of the version that a save in this browser made and the storefront wasn't told of. It is
   * kept through a reload and a closed tab, or the operator couldn't send it again.
   */
  const [untold, setUntold] = useState(keptUntold)
  const live = data && openingOn(data.versions[0]?.content)
  const about = live && (edited ?? live)

  const save = useAdminMutation({
    mutationFn: (page: EditedAbout) =>
      sdk.client.fetch<AboutVersionAnswer>(ROUTE, { method: "POST", body: page }),
    onSuccess: ({ version, storefront_told }, saved) => {
      queryClient.setQueryData<AboutVersionsDTO>(
        QUERY_KEY,
        (before) => before && { ...before, versions: [version, ...before.versions] }
      )
      // The answer to a read that was under way could be from before the save.
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      // What was typed while the save was on its way stays to be saved.
      setEdited((now) => (now && isSame(now, saved) ? null : now))
      const missed = storefront_told ? null : version.id
      setUntold(missed)
      keepUntold(missed)
      if (storefront_told) toast.success("The About page is saved")
    },
    onError: (error) => toast.error(reasonOf(error, NO_REASON)),
  })

  /** Saves the page, or says what stops it and goes to the first of what does. */
  const trySave = (page: EditedAbout) => {
    const problems = problemsOf(page)
    if (problems.length === 0) return save.mutate(page)
    toast.error(problems.map(({ sentence }) => sentence).join(" "))
    document.getElementById(problems[0].elementId)?.focus()
  }

  return {
    /** The page as the editor shows it, once it has loaded. */
    about,
    /** The page didn't load. It stays so while the editor tries again, until it does. */
    failed: !about && errorUpdateCount > 0,
    trying: isFetching,
    tryAgain: () => void refetch(),
    /** Puts another page in the editor, made from the one that is there. The store shows it at a save. */
    edit: (change: (now: EditedAbout) => EditedAbout) => {
      if (!live) return
      setEdited((now) => {
        const next = change(now ?? live)
        // A save on its way replaces the live page, so a change put back to it is a change still.
        return isSame(next, live) && !save.isPending ? null : next
      })
    },
    /**
     * Whether the page in the editor is another than the live one, so there is something to save.
     * Another tab may have saved the same since.
     */
    changed: Boolean(edited && live && !isSame(edited, live)),
    /**
     * Whether the storefront wasn't told of the live version, so it can show the one before it. It is
     * saved, so there is nothing to lose, and one more save tells the storefront again.
     */
    untold: untold !== null && untold === data?.versions[0]?.id,
    save: () => about && trySave(about),
    saving: save.isPending,
  }
}
