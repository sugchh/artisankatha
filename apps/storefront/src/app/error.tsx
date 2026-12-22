"use client"
// Next.js draws a route's error page in the browser, so this file is a Client Component.

import { useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"

import { ErrorState } from "@/components/feedback/error-state"
import { pageContainer } from "@/lib/layout"

/**
 * A page's error page: the error state inside the header and footer, which the root layout keeps
 * drawing. "Try again" asks the server for the page again, and draws it here once it loads.
 */
export default function RouteError({
  error,
  reset,
  retry,
}: {
  error: unknown
  reset: () => void
  retry: () => void
}) {
  // Next.js takes an error away only when the path changes. A search, a sort and a filter change only
  // what follows it, so without this Back from one that failed stayed here (ADR 0165).
  const search = useSearchParams()
  const [failed] = useState(search)
  useEffect(() => {
    if (search !== failed) reset()
  }, [search, failed, reset])
  return (
    <div className={pageContainer}>
      <ErrorState error={error} retry={retry} />
    </div>
  )
}
