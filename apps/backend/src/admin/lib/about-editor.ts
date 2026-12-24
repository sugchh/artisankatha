import {
  ABOUT_PHOTOGRAPHS,
  ABOUT_PLACES,
  ABOUT_RELEASE_WORDS,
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

export function useAboutEditor() {
  const queryClient = useQueryClient()
  const { data, isFetching, errorUpdateCount, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => sdk.client.fetch<AboutVersionsDTO>(ROUTE),
  })
  // What the operator changed stands beside the page that was read, which may be read again at any
  // time. It is null until the first change, and again after a save.
  const [edited, setEdited] = useState<EditedAbout | null>(null)
  const live = data && openingOn(data.versions[0]?.content)
  const about = live && (edited ?? live)
  const changed = !!live && !!edited && !isSame(edited, live)

  const save = useAdminMutation({
    mutationFn: (page: EditedAbout) =>
      sdk.client.fetch<AboutVersionAnswer>(ROUTE, { method: "POST", body: page }),
    onSuccess: ({ version }, saved) => {
      queryClient.setQueryData<AboutVersionsDTO>(QUERY_KEY, (before) => ({
        versions: [version, ...(before?.versions ?? [])],
      }))
      setEdited((now) => (now === saved ? null : now))
      toast.success("The About page is saved")
    },
    onError: (error) => toast.error(error.message),
  })

  return {
    /** The page as the editor shows it, once it has loaded. */
    about,
    /** The page didn't load. It stays so while the editor tries again, until it does. */
    failed: !about && errorUpdateCount > 0,
    trying: isFetching,
    tryAgain: () => void refetch(),
    /** Changes the page in the editor, which the store shows at the next save. */
    edit: (change: (now: EditedAbout) => EditedAbout) =>
      live && setEdited((now) => change(now ?? live)),
    /** Whether the page in the editor is another than the live one. */
    changed,
    save: () => about && save.mutate(about),
    saving: save.isPending,
  }
}
