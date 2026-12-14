import { crc32, deflateSync } from "node:zlib"

import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test"

import { adminApi, signInToAdmin, stockOf, type AdminApi, type Json } from "../admin-api"

// The old store's journeys through the Listing details widget at 390 px, Admin's width, and the
// store's own journey for the facts form and its readiness panel (ADR 0113, ADR 0114). A saved
// fact is the owner's word (ADR 0112), so the old journeys' owner answers and the care
// confirmation are deleted, and a making method left blank stands where the old store's said
// "unconfirmed". The old journeys wait for the slices they read: the place a piece comes from, the
// GST rate class and a craft found by its other spellings (41), uploads to the store's own limit
// (33) and Admin's roles (76).
//
// Each journey makes its pieces as drafts through the same Admin API the dashboard calls, on the
// item type and category the operator keeps, and deletes them again.

// The journeys find or make the same item type and category, and two that make one at the same
// moment both fail. So this file's journeys run one after another, in one worker.
test.describe.configure({ mode: "default" })

// A 1x1 PNG: the photograph's pixels do not matter to the widget.
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
)

// A photograph the size a phone takes (about 2.4 MB): a 900 by 900 PNG of
// noise, stored uncompressed, so the file is larger than Medusa's default
// Admin upload limit of 1 MB and within the store's own 10 MB.
function phoneSizedPng(): Buffer {
  const side = 900
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, "ascii"), data])
    const check = Buffer.alloc(4)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(side, 0)
  header.writeUInt32BE(side, 4)
  header[8] = 8 // bits per channel
  header[9] = 2 // RGB
  const row = 1 + side * 3
  const pixels = Buffer.alloc(row * side)
  let seed = 1
  for (let at = 0; at < pixels.length; at += 1) {
    if (at % row === 0) continue // each row's filter byte stays 0
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    pixels[at] = seed >>> 24
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

async function findOrCreate(
  api: AdminApi,
  list: string,
  keys: Readonly<{ list: string; one: string }>,
  match: (row: Json) => boolean,
  body: Json
): Promise<string> {
  const found = ((await api.get(list))[keys.list] as Json[]).find(match)
  if (found) return String(found.id)
  const created = (await api.post(list.split("?")[0]!, body))[keys.one] as Json
  return String(created.id)
}

/**
 * K.5 step 1: the native product, as whoever enters it creates it before the
 * widget, on the item type and category the operator keeps and the store's
 * shipping profile, and its stock at the warehouse unless the journey enters
 * it on a screen.
 */
async function createDraftFan(
  api: AdminApi,
  handle: string,
  {
    operator = api,
    stocked = 6,
    photographed = true,
  }: Readonly<{ operator?: AdminApi; stocked?: number | null; photographed?: boolean }> = {}
) {
  const { stores } = (await api.get("/admin/stores")) as { stores: Json[] }
  const channelId = String(stores[0]!.default_sales_channel_id)
  const { stock_locations } = (await api.get("/admin/stock-locations")) as {
    stock_locations: Json[]
  }
  const warehouseId = String(stores[0]!.default_location_id ?? stock_locations[0]!.id)
  const { shipping_profiles } = (await api.get("/admin/shipping-profiles")) as {
    shipping_profiles: Json[]
  }
  const typeId = await findOrCreate(
    operator,
    "/admin/product-types?value=Hand%20fan",
    { list: "product_types", one: "product_type" },
    (row) => row.value === "Hand fan",
    { value: "Hand fan", metadata: { v: 1, sku_code: "FAN" } }
  )
  const categoryId = await findOrCreate(
    operator,
    "/admin/product-categories?handle=home-decor",
    { list: "product_categories", one: "product_category" },
    (row) => row.handle === "home-decor",
    { name: "Home decor", handle: "home-decor", is_active: true }
  )
  // An upload goes to the backend's static folder, which your own backend serves too and which no
  // run empties, so a piece that needs no photograph leaves it out.
  const images = photographed
    ? ((await api.upload(`${handle}.png`, PIXEL_PNG)) as { files: Json[] }).files.map((file) => ({
        url: file.url,
      }))
    : []

  const { product } = (await api.post("/admin/products", {
    title: "Pattachitra painted hand fan",
    subtitle: "Palm leaf, painted in Naya",
    handle,
    description: "A handmade palm-leaf fan, painted in the Pattachitra style.",
    status: "draft",
    hs_code: "4602",
    type_id: typeId,
    categories: [{ id: categoryId }],
    shipping_profile_id: shipping_profiles[0]!.id,
    sales_channels: [{ id: channelId }],
    images,
    options: [{ title: "Design", values: ["Assorted"] }],
    variants: [
      {
        title: "Assorted",
        options: { Design: "Assorted" },
        manage_inventory: true,
        allow_backorder: false,
        weight: 150,
        length: 35,
        width: 25,
        height: 2,
        prices: [{ amount: 650, currency_code: "inr" }],
      },
    ],
  })) as { product: { id: string; variants: { id: string }[] } }

  if (stocked === null) return product.id
  const variantId = product.variants[0]!.id
  const { variant } = (await api.get(
    `/admin/products/${product.id}/variants/${variantId}?fields=inventory_items.inventory_item_id`
  )) as { variant: { inventory_items: { inventory_item_id: string }[] } }
  await api.post(
    `/admin/inventory-items/${variant.inventory_items[0]!.inventory_item_id}/location-levels`,
    { location_id: warehouseId, stocked_quantity: stocked }
  )
  return product.id
}

/** The handles /store/catalog serves for this one, with the storefront's publishable key. */
async function servedHandles(request: APIRequestContext, api: AdminApi, handle: string) {
  const { api_keys } = (await api.get("/admin/api-keys?type=publishable")) as {
    api_keys: Json[]
  }
  const key = api_keys.find((row) => !row.revoked_at)
  const response = await request.get(`/store/catalog?handle=${handle}`, {
    headers: { "x-publishable-api-key": String(key!.token) },
  })
  expect(response.ok(), await response.text()).toBe(true)
  const { cards } = (await response.json()) as { cards: { handle: string }[] }
  return cards.map((card) => card.handle)
}

/** The status GET /store/catalog/products/:handle answers: 200 for a piece the store shows. */
async function pageStatus(request: APIRequestContext, api: AdminApi, handle: string) {
  const { api_keys } = (await api.get("/admin/api-keys?type=publishable")) as {
    api_keys: Json[]
  }
  const key = api_keys.find((row) => !row.revoked_at)
  const response = await request.get(`/store/catalog/products/${handle}`, {
    headers: { "x-publishable-api-key": String(key!.token) },
  })
  return response.status()
}

const widgetOf = (page: Page) => page.getByRole("region", { name: "Listing details" })

async function choose(page: Page, drawer: Locator, field: string, option: string) {
  await drawer.getByRole("combobox", { name: field }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

async function save(drawer: Locator) {
  await drawer.getByRole("button", { name: "Save" }).click()
  // The drawer closes only when the route accepted the save.
  await expect(drawer).toBeHidden()
}

/** The fan's facts in the intake order, saved. */
async function enterFanFacts(page: Page) {
  const widget = widgetOf(page)
  const drawer = page.getByRole("dialog", { name: "Edit listing details" })
  await widget.getByRole("button", { name: "Edit" }).click()
  await expect(drawer).toBeVisible()

  await drawer.getByLabel("Search crafts by name or alias", { exact: true }).fill("Patachitra")
  await drawer.getByRole("radio", { name: "Pattachitra" }).check()

  await choose(page, drawer, "State", "West Bengal")
  await drawer.getByLabel("District", { exact: true }).fill("Paschim Medinipur")
  await drawer.getByLabel("Cluster", { exact: true }).fill("Naya")
  await choose(page, drawer, "Origin confidence", "Confirmed")

  await drawer.getByRole("button", { name: "Add an item" }).click()
  await drawer.getByLabel("Item 1", { exact: true }).fill("hand fan")
  await drawer.getByRole("button", { name: "Add something not included" }).click()
  await drawer.getByLabel("Not included 1", { exact: true }).fill("stand")

  await drawer.getByRole("switch", { name: "Assorted design" }).click()
  await drawer
    .getByLabel("Assorted note", { exact: true })
    .fill("Each fan is painted by hand, so the one you receive differs from the photographs.")

  await choose(page, drawer, "Stock nature", "Small batch")
  await drawer.getByLabel("Dispatch days, at least", { exact: true }).fill("1")
  await drawer.getByLabel("Dispatch days, at most", { exact: true }).fill("3")

  await drawer.getByRole("checkbox", { name: "Plant fibre" }).check()
  await drawer.getByRole("checkbox", { name: "Paint", exact: true }).check()

  await drawer.getByRole("button", { name: "Add a spec" }).click()
  await drawer.getByLabel("Spec 1 value", { exact: true }).fill("35")
  await drawer.getByLabel("Spec 1 unit", { exact: true }).fill("cm")

  await drawer
    .getByRole("textbox", { name: "Care", exact: true })
    .fill("Wipe with a dry cloth. Keep away from water.")

  await choose(page, drawer, "GST rate class", "Flat 5")

  await drawer
    .getByLabel("Photo 1 alt text", { exact: true })
    .fill("The painted fan, held up against a plain wall")
  await drawer.getByRole("checkbox", { name: "Photo 1 shows the actual piece" }).check()
  await drawer.getByLabel("Photo 1 licence", { exact: true }).fill("Owner's own photograph")

  await save(drawer)
  await expect(widget.getByText(/Suggested SKU: PATT-FAN-\d{3}/)).toBeVisible()
}

test.skip("slice 41: the operator enters a PATT-FAN-001-shaped product by hand, from draft to published", async ({
  page,
  request,
}) => {
  const handle = `pattachitra-hand-fan-${Date.now()}`
  const api = await adminApi(request)
  const productId = await createDraftFan(api, handle)

  await test.step("signs in to Admin with a password at 390 px", async () => {
    await signInToAdmin(page)
  })

  const widget = widgetOf(page)
  const drawer = page.getByRole("dialog", { name: "Edit listing details" })

  await test.step("finds the Listing details widget on the draft, not ready and without details", async () => {
    await page.goto(`/app/products/${productId}`)
    await expect(widget).toBeVisible()
    await expect(widget.getByText("Not ready to publish")).toBeVisible()
    await expect(widget.getByText("The listing details have not been entered")).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  await test.step("enters the facts in the intake order, each with an owner answer", async () => {
    await enterFanFacts(page)
  })

  await test.step("takes the suggested craft-prefixed SKU", async () => {
    const suggested = (await widget.getByText(/Suggested SKU: PATT-FAN-\d{3}/).innerText()).match(
      /PATT-FAN-\d{3}/
    )![0]
    await widget.getByRole("button", { name: "Edit" }).click()
    await expect(drawer.getByRole("textbox", { name: "SKU", exact: true })).toHaveValue(suggested)
    await save(drawer)
    await expect(widget.getByText(/Suggested SKU/)).toBeHidden()

    // The one blocker left is the claim: the making method is blank.
    const blockers = widget.getByRole("list", { name: "Blockers" }).getByRole("listitem")
    await expect(blockers).toHaveCount(1)
    await expect(blockers).toContainText('The description says "handmade"')
    // The linter's word is highlighted in the message (K.5 step 4).
    await expect(blockers.locator("mark")).toHaveText('"handmade"')
  })

  await test.step("publishes it: the panel shows the handmade claim as a blocker, and the store does not serve it", async () => {
    await api.post(`/admin/products/${productId}`, { status: "published" })
    await page.reload()
    await expect(widget.getByText("Published but hidden from the store")).toBeVisible()
    await expect(widget.getByRole("list", { name: "Blockers" })).toContainText(
      'The description says "handmade"'
    )
    expect(await servedHandles(request, api, handle)).toEqual([])
  })

  await test.step("chooses the making method, after which the piece is live and served", async () => {
    await widget.getByRole("button", { name: "Edit" }).click()
    await choose(page, drawer, "Making method", "Hand painted")
    await save(drawer)

    await expect(widget.getByText("Live on the store")).toBeVisible()
    await expect(widget.getByRole("list", { name: "Blockers" })).toBeHidden()
    expect(await servedHandles(request, api, handle)).toEqual([handle])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  // The newest piece is the home's plate, and this one's photograph is one
  // pixel: left live, it is what the budget check measures in place of a
  // seeded photograph (04 E.8, ADR-112).
  await test.step("takes the piece off sale again, so the store the later tiers measure is the seeded one", async () => {
    await api.post(`/admin/products/${productId}`, { status: "draft" })
    expect(await servedHandles(request, api, handle)).toEqual([])
  })
})

// A Cataloguer (ADR-342) enters the same piece: invited by the operator with
// that role alone, they create the draft and its photograph through the Admin
// API, on the item type and category the operator keeps and the store's
// shipping profile, which the role reads, then sign in to Admin, which lands
// them on Orders and refuses it, stock the one piece at the warehouse on the
// product's Stock screen, and finish it in the Listing details widget.
// The operator deletes the piece and the Cataloguer's Admin user at the end,
// whatever happens.
test.skip("slice 76: a Cataloguer enters a piece by hand, from draft to live, and finds Orders refused", async ({
  page,
  request,
}) => {
  const operator = await adminApi(request)
  // @ts-expect-error slice 76: the operator invites an Admin user with a role
  const { login, remove } = await invitedAdmin(operator, request, ["Cataloguer"])
  const handle = `pattachitra-hand-fan-cataloguer-${Date.now()}`
  let productId: string | undefined
  try {
    const api = await adminApi(request, login)
    productId = await createDraftFan(api, handle, { operator, stocked: null })

    await test.step("signs in to Admin and lands on Orders, which Admin refuses", async () => {
      await signInToAdmin(page, login)
      await expect(page).toHaveURL(/\/app\/orders/)
      await expect(page.getByText("An error occurred")).toBeVisible()
    })

    await test.step("stocks the one piece at the warehouse on the product's Stock screen", async () => {
      await page.goto(`/app/products/${productId}/stock`)
      const screen = page.getByRole("dialog", { name: "Manage product stock levels and locations" })
      await expect(screen.getByRole("columnheader", { name: /warehouse/ })).toBeVisible()
      // The variant's cell at the warehouse, "Not enabled" until a quantity
      // is typed, which the grid takes once the cell loses focus.
      const quantity = screen.getByRole("grid").getByRole("textbox")
      await expect(quantity).toHaveAttribute("placeholder", "Not enabled")
      await quantity.fill("1")
      await quantity.blur()
      await screen.getByRole("button", { name: "Save" }).click()
      await expect(page.getByText("Inventory levels updated successfully.")).toBeVisible()
      expect((await stockOf(api, handle)).stocked).toBe(1)
    })

    const widget = widgetOf(page)
    const drawer = page.getByRole("dialog", { name: "Edit listing details" })

    await test.step("enters the facts in the Listing details widget and takes the suggested SKU", async () => {
      await page.goto(`/app/products/${productId}`)
      await expect(widget.getByText("Not ready to publish")).toBeVisible()
      await enterFanFacts(page)
      await widget.getByRole("button", { name: "Edit" }).click()
      await expect(drawer.getByRole("textbox", { name: "SKU", exact: true })).toHaveValue(
        /PATT-FAN-\d{3}/
      )
      await save(drawer)
      await expect(widget.getByText(/Suggested SKU/)).toBeHidden()
    })

    await test.step("publishes it and chooses the making method, after which the piece is live and served", async () => {
      await api.post(`/admin/products/${productId}`, { status: "published" })
      await page.reload()
      await expect(widget.getByText("Published but hidden from the store")).toBeVisible()
      await widget.getByRole("button", { name: "Edit" }).click()
      await choose(page, drawer, "Making method", "Hand painted")
      await save(drawer)
      await expect(widget.getByText("Live on the store")).toBeVisible()
      expect(await servedHandles(request, operator, handle)).toEqual([handle])
    })
  } finally {
    if (productId) await operator.delete(`/admin/products/${productId}`)
    await remove()
  }
  expect(await servedHandles(request, operator, handle)).toEqual([])
})

test("the operator adds a phone-sized photograph in the product's Media section", async ({
  page,
  request,
}) => {
  const handle = `pattachitra-hand-fan-media-${Date.now()}`
  const api = await adminApi(request)
  const productId = await createDraftFan(api, handle)
  const photo = phoneSizedPng()
  expect(photo.length).toBeGreaterThan(1024 * 1024)

  await signInToAdmin(page)
  await page.goto(`/app/products/${productId}/media?view=edit`)
  await page.locator('input[type="file"]').setInputFiles({
    name: "phone-photo.png",
    mimeType: "image/png",
    buffer: photo,
  })
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.getByText("Media was successfully updated.")).toBeVisible()

  // The dashboard sent it, and the store kept it: the draft now has both photographs.
  const { product } = (await api.get(`/admin/products/${productId}?fields=images.url`)) as {
    product: { images: Json[] }
  }
  expect(product.images).toHaveLength(2)
})

/** A saved fact as the widget lists it: the value beside the fact's name. */
const savedFact = (widget: Locator, name: string) =>
  widget
    .getByLabel("Saved facts")
    .locator("div")
    .filter({ has: widget.page().getByText(name, { exact: true }) })
    .locator("dd")

// The facts the widget lists, in its order.
const SUMMARY_ROWS = [
  "Craft",
  "What's included",
  "Assorted design",
  "Stock nature",
  "Dispatch days",
  "Cash on delivery",
  "Returnable",
  "Making method",
  "Materials",
  "Specs",
  "Care",
  "GST rate class",
  "Photographs with alt text",
]

// The store's own journey for the facts form and its readiness panel (ADR 0113, ADR 0114): a draft
// with no facts, not ready; every fact the gate reads saved, and the suggested SKU taken, ready to
// publish; read back after a reload; published, live and served; a piece made to order; a refusal
// before the save; and a SKU that another piece holds.
test("the operator saves a piece's facts in the Listing details widget, until it is live", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const run = Date.now()
  const handle = `listing-details-${run}`
  const ids: string[] = []
  try {
    const fanId = await createDraftFan(api, handle)
    ids.push(fanId)
    const secondId = await createDraftFan(api, `listing-details-second-${run}`, {
      photographed: false,
    })
    ids.push(secondId)

    await signInToAdmin(page)
    const widget = widgetOf(page)
    const drawer = page.getByRole("dialog", { name: "Edit listing details" })
    const blockers = widget.getByRole("list", { name: "Blockers" })
    let sku = ""

    await test.step("finds the widget on a draft with no facts saved, not ready", async () => {
      await page.goto(`/app/products/${fanId}`)
      for (const name of SUMMARY_ROWS) await expect(savedFact(widget, name)).toHaveText("-")
      await expect(widget.getByText("Not ready to publish")).toBeVisible()
      await expect(blockers).toContainText("The listing details have not been entered")
    })

    await test.step("enters every fact the store needs, and saves them", async () => {
      await widget.getByRole("button", { name: "Edit" }).click()
      await drawer.getByRole("radio", { name: "Pattachitra" }).check()
      await drawer.getByRole("button", { name: "Add an item" }).click()
      await drawer.getByLabel("Item 1", { exact: true }).fill("hand fan")
      await choose(page, drawer, "Stock nature", "Small batch")
      await drawer.getByLabel("Dispatch days, at least", { exact: true }).fill("1")
      await drawer.getByLabel("Dispatch days, at most", { exact: true }).fill("3")
      await drawer.getByRole("switch", { name: "Cash on delivery" }).click()
      // The description says "handmade", which only a hand making method stands behind.
      await choose(page, drawer, "Making method", "Hand painted")
      await drawer.getByRole("checkbox", { name: "Paint", exact: true }).check()
      await drawer.getByRole("button", { name: "Add a spec" }).click()
      await drawer.getByLabel("Spec 1 value", { exact: true }).fill("35")
      await drawer.getByLabel("Spec 1 unit", { exact: true }).fill("cm")
      await choose(page, drawer, "GST rate class", "Flat 5")
      await drawer
        .getByLabel("Photo 1 alt text", { exact: true })
        .fill("The painted fan, held up against a plain wall")
      await save(drawer)
      await expect(page.getByText("Listing details saved")).toBeVisible()
      await expect(savedFact(widget, "Craft")).toHaveText("Pattachitra")
      await expect(savedFact(widget, "What's included")).toHaveText("1 hand fan")
      await expect(savedFact(widget, "Stock nature")).toHaveText("Small batch")
      await expect(savedFact(widget, "Dispatch days")).toHaveText("1 to 3")
      await expect(savedFact(widget, "Cash on delivery")).toHaveText("No")
      await expect(savedFact(widget, "Returnable")).toHaveText("Yes")
      await expect(savedFact(widget, "Making method")).toHaveText("Hand painted")
      await expect(savedFact(widget, "Materials")).toHaveText("Paint")
      await expect(savedFact(widget, "Specs")).toHaveText("Length 35 cm")
      await expect(savedFact(widget, "GST rate class")).toHaveText("Flat 5")
      await expect(savedFact(widget, "Photographs with alt text")).toHaveText("1 of 1")
      // With the craft saved, the store can number the piece's SKU, the one thing still missing.
      const suggested = widget.getByText(/Suggested SKU: PATT-FAN-\d{3}/)
      await expect(suggested).toBeVisible()
      sku = (await suggested.innerText()).match(/PATT-FAN-\d{3}/)![0]
      await expect(blockers.getByRole("listitem")).toHaveCount(1)
      await expect(blockers).toContainText("has no SKU")
    })

    await test.step("takes the suggested SKU, after which the piece is ready to publish", async () => {
      await widget.getByRole("button", { name: "Edit" }).click()
      const field = drawer.getByRole("textbox", { name: "SKU", exact: true })
      await expect(field).toHaveValue(sku)
      await expect(field).toHaveAccessibleDescription(`Suggested: ${sku}. Saving writes it.`)
      await save(drawer)
      await expect(widget.getByText("Ready to publish")).toBeVisible()
      await expect(blockers).toBeHidden()
      await expect(widget.getByText(/Suggested SKU/)).toBeHidden()
      // Medusa's own Variants section reads its list again and shows the SKU.
      await expect(page.getByRole("main").getByText(sku, { exact: true })).toBeVisible()
    })

    await test.step("reads the same facts and SKU after a reload", async () => {
      await page.reload()
      await expect(savedFact(widget, "Dispatch days")).toHaveText("1 to 3")
      await expect(widget.getByText("Ready to publish")).toBeVisible()
      const { product } = (await api.get(`/admin/products/${fanId}?fields=variants.sku`)) as {
        product: { variants: { sku: string | null }[] }
      }
      expect(product.variants.map((variant) => variant.sku)).toEqual([sku])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390
      )
    })

    await test.step("published, the piece is live, and the store serves its page", async () => {
      expect(await pageStatus(request, api, handle)).toBe(404)
      await api.post(`/admin/products/${fanId}`, { status: "published" })
      await page.reload()
      await expect(widget.getByText("Live on the store")).toBeVisible()
      // Medusa tells the store's subscriber after the save answers, and the subscriber forgets the
      // catalogue's copy, so the page answers once it has.
      await expect.poll(() => pageStatus(request, api, handle)).toBe(200)
    })

    await test.step("a piece made to order takes no cash and no returns", async () => {
      await widget.getByRole("button", { name: "Edit" }).click()
      await choose(page, drawer, "Stock nature", "Made to order")
      for (const name of ["Cash on delivery", "Returnable"]) {
        const toggle = drawer.getByRole("switch", { name })
        await expect(toggle).not.toBeChecked()
        await expect(toggle).toBeDisabled()
      }
      await save(drawer)
      await expect(savedFact(widget, "Cash on delivery")).toHaveText("No")
      await expect(savedFact(widget, "Returnable")).toHaveText("No")
      // Its dispatch days are saved, so it stays live.
      await expect(widget.getByText("Live on the store")).toBeVisible()
    })

    await test.step("says under the field what to fix, and sends nothing", async () => {
      await widget.getByRole("button", { name: "Edit" }).click()
      const atLeast = drawer.getByLabel("Dispatch days, at least", { exact: true })
      await atLeast.fill("5")
      await drawer.getByRole("button", { name: "Save" }).click()
      await expect(atLeast).toBeFocused()
      await expect(atLeast).toHaveAttribute("aria-invalid", "true")
      await expect(atLeast).toHaveAccessibleDescription(
        "This is more than the days at most. Type 3 or fewer."
      )
      // The form holds a change, so Admin asks before it throws the change away. Escape on the
      // question keeps the change, and Continue after Cancel throws it away.
      const leave = page.getByRole("alertdialog", {
        name: "Are you sure you want to leave this form?",
      })
      await page.keyboard.press("Escape")
      await expect(leave).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(leave).toBeHidden()
      await expect(atLeast).toHaveValue("5")
      await drawer.getByRole("button", { name: "Cancel" }).click()
      await leave.getByRole("button", { name: "Continue" }).click()
      await expect(drawer).toBeHidden()
      await expect(savedFact(widget, "Dispatch days")).toHaveText("1 to 3")
    })

    await test.step("can't give a second piece the same SKU", async () => {
      await page.goto(`/app/products/${secondId}`)
      await widget.getByRole("button", { name: "Edit" }).click()
      await drawer.getByRole("textbox", { name: "SKU", exact: true }).fill(sku)
      await drawer.getByRole("button", { name: "Save" }).click()
      await expect(
        page.getByText("That SKU is already in use. Take the suggested SKU or type another.")
      ).toBeVisible()
      await expect(drawer).toBeVisible()
    })
  } finally {
    // Deleted, the published piece leaves the store, so the speed run later measures the seed's.
    for (const id of ids) await api.delete(`/admin/products/${id}`)
  }
  expect(await pageStatus(request, api, handle)).toBe(404)
})
