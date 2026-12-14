import { expect, request as newRequest, test, type APIRequestContext } from "@playwright/test"

import { adminApi, stockOf, type AdminApi, type Json } from "../admin-api"
import { BACKEND as BACKEND_URL } from "../stack/addresses"

// The cached pages follow Admin (04 T4.6, E.2, D.4): the product page and the
// listings read the catalogue through cached readers under the `catalog`
// tag, and the backend posts that tag to the storefront's private
// /api/revalidate when a product, its stock or its product_details change.
// Each journey edits a Sabai basket, a shown piece no other journey reads,
// through the Admin API the dashboard calls, reads the storefront's HTML as
// the server wrote it, and puts the piece back as it found it; one restocks
// the sold turtle for the card a one-of-a-kind piece in stock shows.
//
// A product_details save revalidates in its workflow's last step, so the
// webhook has landed when the Admin route answers. An edit or a stock change
// revalidates from a subscriber, after the route answers, so the journey
// watches the shop, a cached read of its own, until it shows the change: the
// webhook has then landed. The product page, cached before the edit and not
// requested since, must show the change at its very next request; an
// invalidation that serves stale content while it refreshes would answer that
// request with the old page (ADR-108). The old journey watches the Sabai
// craft page; the craft pages come with slice 41 (ADR 0051), so this one
// watches the Sabai batch's listing, where the basket is on the first page:
// the shop's first page is the Kantha batch's (ADR 0116). The store's own buy row case
// changes the basket's stock and reads the buy row, which reads the stock at
// each request, so the next request shows the change (ADR 0076). Its stock line case reads the
// line the same way: "In stock" above five, the count at five or fewer, and "Sold out" with no
// buy row at none (ADR 0077).

const HANDLE = "pink-rim-round-lidded-basket"
const PRODUCT = `/products/${HANDLE}`
const CRAFT = "/shop?batch=arrived-sabai"
const IN_STOCK = "https://schema.org/InStock"
const OUT_OF_STOCK = "https://schema.org/OutOfStock"

test.describe.configure({ mode: "serial" })

let backend: APIRequestContext
let api: AdminApi
let productId: string

test.beforeAll(async () => {
  backend = await newRequest.newContext({ baseURL: BACKEND_URL })
  api = await adminApi(backend)
  const { products } = (await api.get(`/admin/products?handle=${HANDLE}&fields=id`)) as {
    products: Json[]
  }
  productId = String(products[0]!.id)
})

test.afterAll(async () => {
  await backend.dispose()
})

/** One request for a page, answered with the HTML the server wrote. */
async function html(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path)
  expect(response.status(), path).toBe(200)
  return response.text()
}

/** Reads the shop until it shows the change, which means the webhook has landed. */
async function waitForCraftPage(request: APIRequestContext, shows: (page: string) => boolean) {
  await expect.poll(async () => shows(await html(request, CRAFT)), { timeout: 30_000 }).toBe(true)
}

test("an Admin edit to a published piece shows on its page at the next request after the webhook", async ({
  request,
}) => {
  const { product } = (await api.get(`/admin/products/${productId}?fields=title`)) as {
    product: { title: string }
  }
  const edited = `${product.title} ${Date.now()}`
  expect(await html(request, PRODUCT)).toContain(`>${product.title}</h1>`)
  expect(await html(request, CRAFT)).toContain(`>${product.title}<`)

  await api.post(`/admin/products/${productId}`, { title: edited })
  try {
    await waitForCraftPage(request, (page) => page.includes(edited))
    expect(await html(request, PRODUCT)).toContain(`>${edited}</h1>`)
  } finally {
    await api.post(`/admin/products/${productId}`, { title: product.title })
    await waitForCraftPage(request, (page) => !page.includes(edited))
  }
})

test("a stock change in Admin shows on the buy row at the next request", async ({ page }) => {
  const stock = await stockOf(api, HANDLE)
  const main = page.getByRole("main")
  const add = main.getByRole("button", { name: "Add to bag" })
  const viewBag = main.getByRole("link", { name: "View bag" })
  // One of the basket's three in the bag: the stall has more, so the button stays.
  await page.goto(PRODUCT)
  await add.click()
  // The drawer confirms the add, and hides the page under it until Keep browsing closes it.
  const drawer = page.getByRole("dialog", { name: "Added to your bag" })
  await drawer.getByRole("button", { name: "Keep browsing" }).click()
  await expect(drawer).toBeHidden()
  await expect(add).toBeVisible()

  // Admin leaves one: the bag now holds all the stall has, and the next request reads it so.
  await stock.set(1)
  try {
    await page.reload()
    await expect(viewBag).toBeVisible()
    await expect(add).toHaveCount(0)
  } finally {
    await stock.set(stock.stocked)
  }
  await page.reload()
  await expect(add).toBeVisible()
})

test("a stock change in Admin shows on the stock line at the next request, and Sold out takes the buy row away", async ({
  page,
}) => {
  const stock = await stockOf(api, HANDLE)
  const main = page.getByRole("main")
  const line = main.locator("#stock-line")
  const add = main.getByRole("button", { name: "Add to bag" })
  // The seed's three: a small batch states its count while five or fewer are left.
  await page.goto(PRODUCT)
  await expect(line).toHaveText("3 left in this batch")

  try {
    // Above five, the line says the piece is in stock and gives no count.
    await stock.set(6)
    await page.reload()
    await expect(line).toHaveText("In stock")
    // None left: the line says so, and there is nothing to buy.
    await stock.set(0)
    await page.reload()
    await expect(line).toHaveText("Sold out")
    await expect(add).toHaveCount(0)
  } finally {
    await stock.set(stock.stocked)
  }
  await page.reload()
  await expect(line).toHaveText("3 left in this batch")
  await expect(add).toBeVisible()
})

// It reads a craft's page, which comes with slice 41; the search engines' lesson left it waiting
// (ADR 0104).
test.skip("slice 41: a stock change through the inventory routes shows on the page at the next request after the webhook", async ({
  request,
}) => {
  const stock = await stockOf(api, HANDLE)
  // The piece's card on the craft page, and whether it is the last card and
  // says Sold out: a craft page keeps its sold pieces, last (ADR-146).
  const cards = (page: string) => page.split("<article").slice(1)
  const card = (page: string) => cards(page).find((one) => one.includes(`href="${PRODUCT}"`))
  const soldLast = (page: string) => {
    const last = cards(page).at(-1) ?? ""
    return last.includes(`href="${PRODUCT}"`) && last.includes("Sold out")
  }
  const forSale = (page: string) => !(card(page)?.includes("Sold out") ?? true)

  expect(await html(request, PRODUCT)).toContain(IN_STOCK)
  expect(forSale(await html(request, CRAFT))).toBe(true)

  // Sold out, the piece moves to the end of its craft page's listing under
  // the Sold out badge, and its page's offer says so at the next request.
  await stock.set(0)
  try {
    await waitForCraftPage(request, soldLast)
    const sold = await html(request, PRODUCT)
    expect(sold).toContain(OUT_OF_STOCK)
    expect(sold).not.toContain(IN_STOCK)
  } finally {
    await stock.set(stock.stocked)
    await waitForCraftPage(request, forSale)
  }
  // Restocked, the same holds the other way.
  expect(await html(request, PRODUCT)).toContain(IN_STOCK)
})

// The one-of-a-kind card (05 §7.30, ADR-151): the seed's only one-of-a-kind
// piece is the sold Dokra turtle, so the journey leaves one in stock, reads
// the art listing at 1280 and 360 px once it lists the turtle, and sells it
// out again. Its card carries "One of a kind" and no count, whatever its
// stock.
const TURTLE = "dokra-openwork-turtle"
const ART = "/shop/art"

// The old case reads the card's craft and district too, which come with slice 41. The store's own
// case after it checks the rest.
test.skip("slice 41: a restocked one-of-a-kind piece's card shows its badge and no count", async ({
  page,
  request,
}) => {
  const stock = await stockOf(api, TURTLE)
  const listed = (listing: string) => listing.includes(`href="/products/${TURTLE}"`)
  expect(listed(await html(request, ART))).toBe(false)

  await stock.leaveOne()
  try {
    await expect.poll(async () => listed(await html(request, ART)), { timeout: 30_000 }).toBe(true)
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(ART)
      const card = page
        .getByRole("main")
        .getByRole("article")
        .filter({ has: page.locator(`a[href="/products/${TURTLE}"]`) })
      await expect(card.locator('[data-slot="badge"]')).toHaveText("One of a kind")
      await expect(card.getByText("Dokra, Bankura")).toBeVisible()
      await expect(card.getByText(/\d+ left/)).toHaveCount(0)
    }
  } finally {
    await stock.set(stock.stocked)
    await expect.poll(async () => listed(await html(request, ART)), { timeout: 30_000 }).toBe(false)
  }
})

test("a restocked one-of-a-kind piece's card shows its badge and no count", async ({
  page,
  request,
}) => {
  const stock = await stockOf(api, TURTLE)
  const listed = (listing: string) => listing.includes(`href="/products/${TURTLE}"`)
  expect(listed(await html(request, ART))).toBe(false)

  await stock.leaveOne()
  try {
    await expect.poll(async () => listed(await html(request, ART)), { timeout: 30_000 }).toBe(true)
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(ART)
      const card = page
        .getByRole("main")
        .getByRole("article")
        .filter({ has: page.locator(`a[href="/products/${TURTLE}"]`) })
      await expect(card.locator('[data-slot="badge"]')).toHaveText("One of a kind")
      await expect(card.getByText(/\d+ left/)).toHaveCount(0)
    }
  } finally {
    await stock.set(stock.stocked)
    await expect.poll(async () => listed(await html(request, ART)), { timeout: 30_000 }).toBe(false)
  }
})

test("a product_details save shows on the page at its next request, revalidated before the save answers", async ({
  request,
}) => {
  const { details } = (await api.get(`/admin/products/${productId}/details`)) as {
    details: Json & { whats_included: { items: Json[]; excludes: string[] } }
  }
  const stamp = Date.now()
  const exclude = `gift box ${stamp}`
  expect(await html(request, PRODUCT)).not.toContain(`${stamp}`)

  await api.post(`/admin/products/${productId}/details`, {
    details: {
      ...details,
      whats_included: {
        ...details.whats_included,
        excludes: [...details.whats_included.excludes, exclude],
      },
    },
  })
  try {
    expect(await html(request, PRODUCT)).toContain(`box ${stamp} not included.`)
  } finally {
    await api.post(`/admin/products/${productId}/details`, { details })
  }
})
