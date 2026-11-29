import { describe, expect, it } from "vitest"

import { cn } from "./utils"

describe("cn", () => {
  it("keeps a 05 type role beside a colour", () => {
    expect(cn("text-h2", "text-kajal")).toBe("text-h2 text-kajal")
    expect(cn("text-small text-cotton")).toBe("text-small text-cotton")
    expect(cn("text-label", "text-dust")).toBe("text-label text-dust")
  })

  it("lets a later value of the same group replace the earlier one", () => {
    expect(cn("text-body", "text-small")).toBe("text-small")
    expect(cn("max-w-page", "max-w-measure")).toBe("max-w-measure")
    expect(cn("rounded-sm", "rounded-thumb")).toBe("rounded-thumb")
    expect(cn("duration-240", "duration-280")).toBe("duration-280")
    expect(cn("aspect-piece", "aspect-square")).toBe("aspect-square")
    expect(cn("rounded-sm", "rounded-pill")).toBe("rounded-pill")
  })

  it.skip("slice 36: lets py-4 replace the sections' py-section", () => {
    expect(cn("py-section", "py-4")).toBe("py-4")
  })

  it("merges conditional arguments like clsx", () => {
    expect(cn("rounded-sm", { "bg-haldi": true, "bg-khadi": false }, undefined, ["px-6"])).toBe(
      "rounded-sm bg-haldi px-6"
    )
  })
})
