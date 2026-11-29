import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { MENU_NAV } from "./navigation"

// Every row of the menu leads to a page this store builds, so a shopper never meets the not-found
// page from the menu. A row joins MENU_NAV in the pull request that builds its page (ADR 0041).
const APP = fileURLToPath(new URL("../../app", import.meta.url))

describe("the menu's links", () => {
  it.each(MENU_NAV.map((item) => [item.label, item.href.pathname ?? ""]))(
    "lead %s to a page the app builds, at %s",
    (_, pathname) => {
      expect(existsSync(`${APP}${pathname}/page.tsx`)).toBe(true)
    }
  )
})
