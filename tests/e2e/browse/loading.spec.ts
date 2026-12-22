import { expect, test } from "@playwright/test"

import { expectPageHeading } from "./checks"
import { expectLoader, loader, pressToLoader, watchPrefetches } from "../loader"

// The loader on every page (ADR 0159), the store's own cases. With JavaScript off a page stays on its
// first draw for good, so a case reads the loader with nothing slowed down. A page held back on its
// way shows it after a press on a link. The signed-in pages' cases are account/loading.spec.ts.

const PAGES = [
  "/",
  "/shop",
  "/shop/textiles",
  "/crafts",
  "/crafts/kantha",
  "/products/sky-blue-floral-diary",
  "/search?q=kantha",
  "/bag",
  "/about",
  "/help",
  "/policies/delivery-and-returns",
  "/no-such-page",
  "/login",
  "/register",
  "/forgot-password",
  "/order/view",
]

test("every page opens on the loader alone, in the middle of the screen", async ({
  browser,
  baseURL,
  viewport,
}) => {
  const context = await browser.newContext({ baseURL, viewport, javaScriptEnabled: false })
  const page = await context.newPage()
  for (const path of PAGES) {
    await test.step(path, async () => {
      await page.goto(path)
      await expectLoader(page)
    })
  }
  await context.close()
})

test("a press on a link shows the loader until its page is ready, inside a section too", async ({
  page,
}) => {
  const prefetches = watchPrefetches(page)
  const link = (path: string) =>
    page.getByRole("main").filter({ visible: true }).locator(`a[href="${path}"]`).first()
  await page.goto("/crafts")
  await pressToLoader(page, link("/crafts/kantha"), prefetches)
  await expectPageHeading(page, /^Kantha/)
  await pressToLoader(page, link("/products/sky-blue-floral-diary"), prefetches)
  await expectPageHeading(page, "Sky Blue Floral Diary")
})

test("a press from far down a listing shows the loader on the screen, and Back returns to the place", async ({
  page,
}) => {
  const prefetches = watchPrefetches(page)
  await page.goto("/shop")
  const card = page.getByRole("main").getByRole("article").nth(12).getByRole("link")
  await card.scrollIntoViewIfNeeded()
  const place = () => page.evaluate(() => window.scrollY)
  const pressedAt = await place()
  expect(pressedAt).toBeGreaterThan(800)
  await pressToLoader(page, card, prefetches)
  await expect.poll(place).toBe(0)
  await page.goBack()
  await expectPageHeading(page, "All pieces")
  await expect.poll(place).toBe(pressedAt)
})

test("a move from the shop to a kind of piece shows the loader", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone's navigation is in its menu")
  const prefetches = watchPrefetches(page)
  await page.goto("/shop")
  await expectPageHeading(page, "All pieces")
  const nav = page.getByRole("banner").getByRole("link", { name: "Textiles" })
  await pressToLoader(page, nav, prefetches)
  await expectPageHeading(page, "Textiles")
})

test("the ring sews itself round, and stands whole and still under reduced motion", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto("/shop")
  const stitches = loader(page)
    .locator("path")
    .filter({ hasNot: page.locator("[transform]") })
  const names = () =>
    stitches.evaluateAll((paths) => paths.map((path) => getComputedStyle(path).animationName))
  expect((await names()).filter((name) => name === "sew")).toHaveLength(20)
  await page.emulateMedia({ reducedMotion: "reduce" })
  expect((await names()).filter((name) => name === "sew")).toHaveLength(0)
  for (const opacity of await stitches.evaluateAll((paths) =>
    paths.map((path) => getComputedStyle(path).opacity)
  ))
    expect(opacity).toBe("1")
  await context.close()
})
