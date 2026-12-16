import { existsSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  CRAFTS_OF_INDIA,
  FOOTER_GROUPS,
  LEGAL_LINKS,
  MENU_NAV,
  POLICY_MENU,
  PRIMARY_NAV,
} from "./navigation"

// Every link of the header's row, the menu, the footer and the policy menu leads to a page this
// store builds, so a shopper never meets the not-found page from one. A link joins the navigation
// in the pull request that builds its page (ADR 0041).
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

/** Each link of the shell, once. */
const LINKS = [
  ...new Set([
    ...PRIMARY_NAV,
    ...MENU_NAV,
    ...FOOTER_GROUPS.flatMap(({ links }) => links),
    ...LEGAL_LINKS,
    ...POLICY_MENU,
  ]),
]

describe("the shell's links", () => {
  it.each(LINKS.map((item) => [item.label, item.href.pathname ?? ""]))(
    "lead %s to a page the app builds, at %s",
    (_, pathname) => {
      expect(hasPageFile(pathname)).toBe(true)
    }
  )

  it("list the kinds of piece between New in and Crafts of India, and the gifts last", () => {
    expect(PRIMARY_NAV.map((item) => item.label)).toEqual([
      "New in",
      "Textiles",
      "Home and living",
      "Art",
      "Jewellery",
      "Crafts of India",
      "Gifts under ₹1,000",
    ])
    expect(hasPageFile("/blog")).toBe(false)
  })

  it("leave Crafts of India out of the menu's rows, since it heads the menu's crafts", () => {
    expect(MENU_NAV).toEqual(PRIMARY_NAV.filter((item) => item !== CRAFTS_OF_INDIA))
    expect(MENU_NAV).toHaveLength(PRIMARY_NAV.length - 1)
  })
})
