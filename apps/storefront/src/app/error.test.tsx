// @vitest-environment happy-dom
import { ErrorBoundary } from "next/dist/client/components/error-boundary"
import {
  PathnameContext,
  SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import RouteError from "./error"

// The error page as Next.js draws it: inside Next.js's own error boundary, which clears an error only
// when the path changes. Two searches share /search, so there the error page itself has to give way
// (ADR 0165). No journey can make a search fail on the browser tests' stack. The page's words are
// error-state.test.tsx's.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The search page, where only a search for jute can't be read. */
function Results({ term }: { term: string }) {
  if (term === "jute") throw new Error("the backend is down")
  return <h1>Pieces for {term}</h1>
}

let root: Root

/** Next.js at this search's address, reached by a search, or by Back or Forward. */
const goTo = (term: string) =>
  act(async () =>
    root.render(
      <PathnameContext value="/search">
        <SearchParamsContext value={new URLSearchParams({ q: term })}>
          <ErrorBoundary errorComponent={RouteError}>
            <Results term={term} />
          </ErrorBoundary>
        </SearchParamsContext>
      </PathnameContext>
    )
  )

const heading = () => document.querySelector("h1")?.textContent
const FAILED = "Something went wrong on our side"

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  root = createRoot(document.body.appendChild(document.createElement("div")))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
})

it("gives way on Back from a search that failed, each time", async () => {
  await goTo("kantha")
  for (let time = 1; time <= 2; time += 1) {
    await goTo("jute")
    expect(heading()).toBe(FAILED)
    await goTo("kantha")
    expect(heading()).toBe("Pieces for kantha")
  }
})

it("stands for the next search too when that one fails", async () => {
  await goTo("jute")
  await goTo("jute")
  expect(heading()).toBe(FAILED)
  await goTo("Dhokra")
  expect(heading()).toBe("Pieces for Dhokra")
})
