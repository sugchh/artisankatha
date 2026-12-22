// @vitest-environment happy-dom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { PageLoader } from "./page-loader"

// The loader after a press (ADR 0159), as the browser mounts it. browse/loading.spec.ts has the press
// itself, from far down a listing.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => vi.restoreAllMocks())

describe("the loader in place of a page", () => {
  it("brings the window to the top, and gives way to the next page where scrollTo answers with a promise, as Chrome's does", async () => {
    const scrollTo = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => Promise.resolve() as unknown as void)
    const root = createRoot(document.body.appendChild(document.createElement("div")))

    await act(async () => root.render(<PageLoader />))
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: "instant" })

    await act(async () => root.render(<h1>The next page</h1>))
    expect(document.querySelector("h1")?.textContent).toBe("The next page")
    await act(async () => root.unmount())
  })
})
