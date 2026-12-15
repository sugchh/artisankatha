import { expect, test, type Page } from "@playwright/test"

import { expectBrandCard, expectPhotographCard } from "./checks"

// What a search engine and a link's preview read from the store (ADR 0104). The unit tests hold
// the rules; this file holds what Next.js does with them: a page's own card in place of the brand
// card, the structured data in the server's HTML, and the robots file and the sitemap at their
// addresses. The store's own file: the old store reads these inside journeys of round 3.

const DIARY = "/products/sky-blue-floral-diary"

/** The page's structured data, each script parsed, by its type. */
async function structuredData(page: Page): Promise<Map<unknown, Record<string, unknown>>> {
  const scripts = page.locator('script[type="application/ld+json"]')
  const all = (await scripts.allTextContents()).map((text) => JSON.parse(text))
  return new Map(all.map((data) => [data["@type"], data]))
}

test("the home names the store and the site, points at itself and takes the brand card", async ({
  page,
}) => {
  await page.goto("/")
  // Next.js writes the home's canonical as the bare origin, which is the same address.
  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href")
  expect(new URL(canonical!).href).toBe(new URL("/", page.url()).href)
  expect([...(await structuredData(page)).keys()].sort()).toEqual(["Organization", "WebSite"])
  await expectBrandCard(page)
})

test("a piece's page points at itself, takes its photograph as its card, and states its Product and trail", async ({
  page,
}) => {
  await page.goto(DIARY)
  const origin = new URL(page.url()).origin
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${origin}${DIARY}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\S/)
  const main = page.getByRole("main")
  await expectPhotographCard(page, main.getByRole("img", { name: "Sky Blue Floral Diary" }).first())

  const data = await structuredData(page)
  expect([...data.keys()].sort()).toEqual(["BreadcrumbList", "Product"])
  expect(data.get("Product")).toMatchObject({
    name: "Sky Blue Floral Diary",
    offers: { "@type": "Offer", url: `${origin}${DIARY}`, priceCurrency: "INR" },
  })
})

test("the robots file keeps the checkout out and names the sitemap, which lists the shop, a kind, the crafts and a piece", async ({
  request,
  baseURL,
}) => {
  const robots = await request.get("/robots.txt")
  expect(robots.status()).toBe(200)
  const rules = await robots.text()
  expect(rules).toMatch(/^Disallow: \/checkout$/m)
  expect(rules).toMatch(new RegExp(`^Sitemap: ${new URL("/sitemap.xml", baseURL).href}$`, "m"))

  const sitemap = await request.get("/sitemap.xml")
  expect(sitemap.status()).toBe(200)
  expect(sitemap.headers()["content-type"]).toContain("xml")
  const paths = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, url]) => new URL(url!).pathname
  )
  expect(paths).toEqual(
    expect.arrayContaining(["/", "/shop", "/crafts", "/shop/textiles", "/crafts/kantha", DIARY])
  )
})
