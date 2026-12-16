import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { expect, it, vi } from "vitest"

import { photo, typeValue } from "@/lib/catalogue.fixtures"
import { readHome } from "@/lib/data/home"

import Home from "./page"

// The home as the server draws it, with its one read stubbed: which section stands where. What each
// section shows is lib/home.test.ts's question, and how it draws is its own file's.

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: string | UrlObject }) => (
    <a href={typeof href === "string" ? href : `${href.pathname}${href.search ?? ""}`} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))
vi.mock("@/lib/data/home", () => ({ readHome: vi.fn() }))

it("opens with Shop by type, over the plate, each type leading to the shop and none marked", async () => {
  vi.mocked(readHome).mockResolvedValue({
    plate: { kind: "store" },
    justIn: [],
    crafts: [],
    craftPhotos: new Map(),
    statements: [],
    types: ["Saree", "Basket"].map((label) => typeValue(label, 3, { images: [photo(label)] })),
  })
  const markup = renderToStaticMarkup(await Home())
  const rail = markup.match(/<nav aria-label="Shop by type".*?<\/nav>/)?.[0] ?? ""

  expect([...rail.matchAll(/<a href="([^"]*)"/g)].map(([, href]) => href)).toEqual([
    "/shop?type=saree",
    "/shop?type=basket",
  ])
  expect(rail).not.toContain("aria-current")
  expect(markup.indexOf("<nav")).toBeLessThan(markup.indexOf("<h1"))
})
