import {
  ABOUT_PHOTOGRAPHS,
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

import { useAdminMutation } from "./mutation"
import { sdk } from "./sdk"

// The About editor's state (ADR 0175): the page it shows, read from the saved versions that
// GET /admin/pages/about answers, what the operator changed since, and the one save of it all.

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

/** Something that stops a save: the operator's sentence, and the place whose words it is about. */
type Problem = Readonly<{ sentence: string; place?: AboutPlace }>

const listed = new Intl.ListFormat("en-GB")

/** All that stops a save of this page. The save's own schema says it, but for an empty frame. */
function problemsOf({ words, photographs }: EditedAbout): Problem[] {
  const empty = photographs.flatMap((photograph, at) => (photograph ? [] : [at]))
  const { error } = AboutV1.safeParse({
    words,
    photographs: photographs.map((photograph) => photograph ?? { url: "", alt: "" }),
  })
  const problems = (error?.issues ?? []).flatMap(({ message, path: [part, which] }): Problem[] => {
    if (part === "words") return [{ sentence: message, place: which as AboutPlace }]
    return empty.includes(which as number) ? [] : [{ sentence: message }]
  })
  if (empty.length === 0) return problems
  const numbers = listed.format(empty.map((at) => String(at + 1)))
  const missing =
    empty.length === 1 ? `Photograph ${numbers} is missing.` : `Photographs ${numbers} are missing.`
  return [...problems, { sentence: missing }]
}

export function useAboutEditor() {
  const queryClient = useQueryClient()
  const { data, isFetching, errorUpdateCount, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => sdk.client.fetch<AboutVersionsDTO>(ROUTE),
  })
  // The page as the operator changed it stands beside the one that was read, which may be read again
  // at any time. It is null while the two are the same.
  const [edited, setEdited] = useState<EditedAbout | null>(null)
  const live = data && openingOn(data.versions[0]?.content)
  const about = live && (edited ?? live)

  const save = useAdminMutation({
    mutationFn: (page: EditedAbout) =>
      sdk.client.fetch<AboutVersionAnswer>(ROUTE, { method: "POST", body: page }),
    onSuccess: ({ version }, saved) => {
      queryClient.setQueryData<AboutVersionsDTO>(QUERY_KEY, (before) => ({
        versions: [version, ...(before?.versions ?? [])],
      }))
      // The answer to a read that was under way could be from before the save.
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      // What was typed while the save was on its way stays to be saved.
      setEdited((now) => (now && isSame(now, saved) ? null : now))
      toast.success("The About page is saved")
    },
    onError: (error) => toast.error(error.message),
  })

  /** Saves the page, or says what stops it and goes to the first place that does. */
  const trySave = (page: EditedAbout) => {
    const problems = problemsOf(page)
    if (problems.length === 0) return save.mutate(page)
    toast.error(problems.map(({ sentence }) => sentence).join(" "))
    const first = problems.find(({ place }) => place)?.place
    if (first) document.getElementById(wordsId(first))?.focus()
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
        return isSame(next, live) ? null : next
      })
    },
    /** Whether the page in the editor is another than the live one, so there is something to save. */
    changed: edited !== null,
    save: () => about && trySave(about),
    saving: save.isPending,
  }
}
