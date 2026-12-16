// @vitest-environment happy-dom
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import type { UrlObject } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { MenuCraft } from "@/lib/data/pieces"

import { MobileNav } from "./mobile-nav"
import { MENU_NAV } from "./navigation"

// The menu's crafts, in a browser's DOM (DESIGN.md, Craft tiles; Issue 263): under the navigation's
// rows, Crafts of India and then each craft with pieces for sale. Nothing of them is in the page
// until the menu opens, so no page pays for their photographs. Which crafts, and in what order, is
// lib/data/pieces.test.ts's question.

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: UrlObject }) => (
    <a href={href.pathname ?? ""} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))
const address = vi.hoisted(() => ({ path: "/" }))
vi.mock("next/navigation", () => ({
  usePathname: () => address.path,
  useSearchParams: () => new URLSearchParams(),
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const CRAFTS: MenuCraft[] = [
  {
    handle: "kantha",
    name: "Kantha",
    district: "Birbhum",
    photo: "https://media.test/stole.webp",
  },
  {
    handle: "sabai",
    name: "Sabai",
    district: "Jhargram",
    photo: "https://media.test/basket.webp",
  },
]

let root: Root | undefined

/** The menu's button on a page at this address, over a menu of these crafts. */
async function mount(path: string, crafts: readonly MenuCraft[] = CRAFTS) {
  address.path = path
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root!.render(
      <MobileNav
        items={MENU_NAV}
        crafts={Promise.resolve(crafts)}
        help={null}
        account={<p>Sign in</p>}
        lockup={<p>artisankatha</p>}
      >
        <svg />
      </MobileNav>
    )
  )
}

/** The menu once a press has opened it. */
async function opened(): Promise<HTMLElement> {
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="Open menu"]')!.click()
    await import("./menu-drawer")
  })
  return document.querySelector<HTMLElement>("[role=dialog]")!
}
const section = (menu: HTMLElement) =>
  menu.querySelector<HTMLElement>('section[aria-labelledby="menu-crafts"]')
const current = (menu: HTMLElement) =>
  [...menu.querySelectorAll('[aria-current="page"]')].map((link) => link.getAttribute("href"))

beforeEach(() => {
  document.body.replaceChildren()
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
})

describe("the menu's crafts", () => {
  it("head with Crafts of India, then name each craft over its district, under the navigation's rows", async () => {
    await mount("/")
    const menu = await opened()
    const crafts = section(menu)!

    expect(menu.querySelector("#menu-crafts")?.textContent).toBe("Crafts of India")
    expect(
      [...crafts.querySelectorAll("a")].map((link) => [link.getAttribute("href"), link.textContent])
    ).toEqual([
      ["/crafts", "Crafts of India"],
      ["/crafts/kantha", "KanthaBirbhum"],
      ["/crafts/sabai", "SabaiJhargram"],
    ])
    const rows = menu.querySelector('nav[aria-label="Menu"]')!
    expect(rows.compareDocumentPosition(crafts)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    // The navigation's rows leave Crafts of India to the section.
    expect(rows.textContent).not.toContain("Crafts of India")
  })

  it("fetch their photographs only once the menu opens, each 40 px wide with no alt of its own", async () => {
    await mount("/")
    expect(document.querySelector("img")).toBeNull()

    const photos = [...(await opened()).querySelectorAll("img")]
    expect(photos.map((photo) => photo.getAttribute("src"))).toEqual([
      "https://media.test/stole.webp",
      "https://media.test/basket.webp",
    ])
    for (const photo of photos) {
      expect(photo.getAttribute("width")).toBe("40")
      expect(photo.getAttribute("alt")).toBe("")
    }
  })

  it.each([
    ["/crafts", ["/crafts"]],
    ["/crafts/sabai", ["/crafts/sabai"]],
    ["/shop/textiles", ["/shop/textiles"]],
  ])("mark one row of the whole menu on %s", async (path, marked) => {
    await mount(path)
    expect(current(await opened())).toEqual(marked)
  })

  it("leave the menu out of their section while no craft has a piece, or the stall couldn't be read", async () => {
    await mount("/", [])
    const menu = await opened()
    expect(section(menu)).toBeNull()
    expect(menu.querySelectorAll('nav[aria-label="Menu"] a')).toHaveLength(MENU_NAV.length)
  })

  it("name a craft alone when no source records its district", async () => {
    await mount("/", [{ handle: "sabai", name: "Sabai", district: null, photo: null }])
    const rows = section(await opened())!.querySelectorAll("li")
    expect([...rows].map((row) => row.textContent)).toEqual(["Sabai"])
  })
})
