import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test"

import type { AdminApi, Json } from "../admin-api"

// What Admin's journeys through a piece's listing details share: a draft piece to work on, the
// Listing details widget and its drawer, and whether the store serves the piece.

// A 1x1 PNG: the photograph's pixels do not matter to the widget, nor to the About editor.
export const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
)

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
export async function createDraftFan(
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

/** The status GET /store/catalog/products/:handle answers: 200 for a piece the store shows. */
export async function pageStatus(request: APIRequestContext, api: AdminApi, handle: string) {
  const { api_keys } = (await api.get("/admin/api-keys?type=publishable")) as {
    api_keys: Json[]
  }
  const key = api_keys.find((row) => !row.revoked_at)
  const response = await request.get(`/store/catalog/products/${handle}`, {
    headers: { "x-publishable-api-key": String(key!.token) },
  })
  return response.status()
}

export const widgetOf = (page: Page) => page.getByRole("region", { name: "Listing details" })

export async function choose(page: Page, drawer: Locator, field: string, option: string) {
  await drawer.getByRole("combobox", { name: field }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

export async function save(drawer: Locator) {
  await drawer.getByRole("button", { name: "Save" }).click()
  // The drawer closes only when the route accepted the save.
  await expect(drawer).toBeHidden()
}

/** The Listing details drawer, open on the piece's page. */
export async function openDetails(page: Page): Promise<Locator> {
  await widgetOf(page).getByRole("button", { name: "Edit" }).click()
  const drawer = page.getByRole("dialog", { name: "Edit listing details" })
  await expect(drawer).toBeVisible()
  return drawer
}

/** A saved fact as the widget lists it: the value beside the fact's name. */
export const savedFact = (widget: Locator, name: string) =>
  widget
    .getByLabel("Saved facts")
    .locator("div")
    .filter({ has: widget.page().getByText(name, { exact: true }) })
    .locator("dd")
