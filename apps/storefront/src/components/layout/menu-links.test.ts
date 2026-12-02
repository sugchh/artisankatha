import { existsSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { MENU_NAV } from "./navigation"

// Every row of the menu leads to a page this store builds, so a shopper never meets the not-found
// page from the menu. A row joins MENU_NAV in the pull request that builds its page (ADR 0041).
const APP = fileURLToPath(new URL("../../app", import.meta.url))

/**
 * Whether the app has a page file for a path. Each part of the path is a folder of that name, or
 * the folder in square brackets beside it, which takes any name: /shop/textiles is the page of
 * app/shop/[category]. Whether Medusa has the category is the browser tests' question.
 */
function hasPageFile(pathname: string): boolean {
  let folder = APP
  for (const part of pathname.split("/").filter(Boolean)) {
    const named = `${folder}/${part}`
    const dynamic = readdirSync(folder).find((name) => /^\[\w+\]$/.test(name))
    if (existsSync(named)) folder = named
    else if (dynamic) folder = `${folder}/${dynamic}`
    else return false
  }
  return existsSync(`${folder}/page.tsx`)
}

describe("the menu's links", () => {
  it.each(MENU_NAV.map((item) => [item.label, item.href.pathname ?? ""]))(
    "lead %s to a page the app builds, at %s",
    (_, pathname) => {
      expect(hasPageFile(pathname)).toBe(true)
    }
  )

  it("lists New in, then the four kinds of piece", () => {
    expect(MENU_NAV.map((item) => item.label)).toEqual([
      "New in",
      "Textiles",
      "Home and living",
      "Art",
      "Jewellery",
    ])
    expect(hasPageFile("/blog")).toBe(false)
  })
})
