import type { ReactNode } from "react"

import { SearchLoader } from "@/components/feedback/page-loader"

/**
 * The search page's frame: the loader of a search made on it. Keep islands out of it: the header's
 * search icon fetches this layout ahead, so an island's script would load on every page of a phone.
 */
export default function SearchLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SearchLoader />
      {children}
    </>
  )
}
