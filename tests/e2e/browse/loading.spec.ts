import { expect, test } from "@playwright/test"

import { expectPageHeading } from "./checks"
import { expectLoader, loader, pressToLoader, serveContentLate, watchPrefetches } from "../loader"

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

// The browser looks for the part until the page has loaded, and the part can still be hidden then.
for (const address of [
  "/help#wheres-my-order",
  "/policies/delivery-and-returns#returns",
  "/crafts/kantha#pieces",
]) {
  test(`${address} opens at its part when the page comes after its loader`, async ({
    page,
    baseURL,
  }) => {
    const late = await serveContentLate(baseURL!)
    await page.goto(late.origin + address)
    await expect(page.locator(new URL(address, late.origin).hash)).toBeInViewport()
    late.close()
  })
}

test("a press before the first page is ready leaves none of that page under the loader", async ({
  page,
}) => {
  // A script of React's own, $RV, puts a page's streamed parts in place, each a pair of its place
  // and its content. The page's own are held back here until the press has hidden the page, since
  // React doesn't hide what comes after that. The header's go in at once, so its links work.
  await page.addInitScript(() => {
    const held: Element[][] = []
    let reveal: (parts: Element[]) => void
    const hold = (parts: Element[]) => {
      while (parts.length > 0) {
        const pair = parts.splice(0, 2)
        if (pair[0]!.closest("main")) held.push(pair)
        else reveal(pair)
      }
    }
    Object.defineProperty(window, "$RV", {
      get: () => hold,
      set: (script: typeof reveal) => (reveal = script),
    })
    const revealHeld = () => held.splice(0).map((pair) => reveal(pair)).length
    Object.assign(window, { revealHeld })
  })
  const prefetches = watchPrefetches(page)
  await page.goto("/shop")
  await expectLoader(page)
  const left = page.locator("main h1", { hasText: "All pieces" })
  const bag = page.getByRole("banner").locator('a[href="/bag"]').filter({ visible: true })
  // The header fills in after the first draw, so the press waits until it has.
  await prefetches.settle()
  await pressToLoader(page, bag, prefetches, async () => {
    const revealed = await page.evaluate(() =>
      (window as unknown as { revealHeld: () => number }).revealHeld()
    )
    // None: React has another name for its script, and this case would read nothing.
    expect(revealed).toBeGreaterThan(0)
    await expect(left).toBeAttached()
    // React draws a frame or two after the script, so the reading waits for them.
    await page.waitForTimeout(200)
    expect(await left.isVisible()).toBe(false)
    await expectLoader(page)
  })
  await expect(left).toBeHidden()
  await expectPageHeading(page, "Your bag is empty")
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
