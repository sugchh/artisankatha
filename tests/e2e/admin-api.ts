import { expect, type APIRequestContext, type Page } from "@playwright/test"

// The backend's Admin API as the browser tests call it: signed in as the operator that
// stack/backend.sh makes with `medusa user`, with the token Admin's own sign-in page gets. The
// revalidate journey changes a piece through it. The address and the password belong to the
// tests' own database, artisankatha_e2e, which each run makes empty. The buy row's journeys
// change a piece's stock through it, and put it back. The facts form's journey makes its draft
// pieces through it, and signs in to Admin's own page with the same address and password.

/** An Admin user's sign-in: their address and password. */
type AdminLogin = Readonly<{ email: string; password: string }>

export const OPERATOR: AdminLogin = {
  email: "e2e-operator@artisankatha.test",
  password: "e2e-operator-password-not-for-production",
}

/**
 * Exports a list of Admin's as the operator does, and saves the file from Admin's newest notice, once
 * it has come. Answers the file, and the address that the notice links.
 */
export async function saveExport(page: Page, list: "orders" | "products") {
  await page.goto(`/app/${list}`)
  await page.getByRole("link", { name: "Export" }).click()
  // Medusa 2.23.1 draws the pieces' form twice, and each hides the other from a screen reader.
  const form = page.getByRole("dialog", { includeHidden: true }).last()
  await form.getByRole("button", { name: "Export", includeHidden: true }).click()
  await expect(page).toHaveURL(new RegExp(`/app/${list}$`))
  const notices = page.getByRole("dialog", { name: "Notifications" })
  const title = { orders: "Order export", products: "Product export" }[list]
  // Admin reads its notices as they open, and then not again for a while, but for a page that is new.
  await expect(async () => {
    await page.reload()
    await expect(page.getByRole("link", { name: "Export" })).toBeVisible()
    await page.keyboard.press("Control+n") // Admin's own key: the button for them has no name
    await expect(notices.getByText(title, { exact: true })).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  const link = notices.getByRole("link").first()
  const saving = page.waitForEvent("download")
  await link.click()
  const address = new URL((await link.getAttribute("href"))!, page.url()).href
  return { file: await saving, address }
}

export type Json = Record<string, unknown>

/** Signs an Admin user in on Admin's own page, the operator unless another is named. */
export async function signInToAdmin(page: Page, who: AdminLogin = OPERATOR) {
  await page.goto("/app/login")
  await page.getByRole("textbox", { name: "Email" }).fill(who.email)
  await page.getByPlaceholder("Password").fill(who.password)
  await page.getByRole("button", { name: "Continue with Email" }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/**
 * Signs an Admin user, the operator unless another is named, in to the Admin API, and answers each
 * call's JSON. Any other status fails.
 */
export async function adminApi(request: APIRequestContext, who: AdminLogin = OPERATOR) {
  const signIn = await request.post("/auth/user/emailpass", { data: who })
  expect(signIn.ok(), await signIn.text()).toBe(true)
  const { token } = (await signIn.json()) as { token: string }
  const headers = { authorization: `Bearer ${token}` }
  const answer = async (response: Awaited<ReturnType<APIRequestContext["get"]>>) => {
    expect(response.ok(), `${response.url()}: ${await response.text()}`).toBe(true)
    return (await response.json()) as Json
  }
  return {
    get: async (path: string) => answer(await request.get(path, { headers })),
    post: async (path: string, data: Json) => answer(await request.post(path, { headers, data })),
    delete: async (path: string) => answer(await request.delete(path, { headers })),
    upload: async (name: string, buffer: Buffer) =>
      answer(
        await request.post("/admin/uploads", {
          headers,
          multipart: { files: { name, mimeType: "image/png", buffer } },
        })
      ),
  }
}

export type AdminApi = Awaited<ReturnType<typeof adminApi>>

/**
 * The stock of a piece's first variant at the warehouse, as Admin's inventory
 * routes hold it: the quantity a journey found, and a setter, so a journey
 * that changes it puts it back.
 */
export async function stockOf(api: AdminApi, handle: string) {
  const { products } = (await api.get(
    `/admin/products?handle=${handle}&fields=variants.inventory_items.inventory_item_id`
  )) as { products: { variants: { inventory_items: { inventory_item_id: string }[] }[] }[] }
  const itemId = products[0]!.variants[0]!.inventory_items[0]!.inventory_item_id
  type Level = { location_id: string; stocked_quantity: number; reserved_quantity: number }
  const levels = async () =>
    (
      (await api.get(`/admin/inventory-items/${itemId}/location-levels`)) as {
        inventory_levels: Level[]
      }
    ).inventory_levels
  const { location_id, stocked_quantity } = (await levels())[0]!
  const set = (quantity: number) =>
    api.post(`/admin/inventory-items/${itemId}/location-levels/${location_id}`, {
      stocked_quantity: quantity,
    })
  return {
    stocked: stocked_quantity,
    set,
    /**
     * Holds `quantity` at the warehouse by an Admin reservation, as an order
     * holds what it bought, and answers the way to let it go again.
     */
    reserve: async (quantity: number) => {
      const { reservation } = (await api.post("/admin/reservations", {
        inventory_item_id: itemId,
        location_id,
        quantity,
        description: "End-to-end journey",
      })) as { reservation: { id: string } }
      return () => api.delete(`/admin/reservations/${reservation.id}`)
    },
    /**
     * Leaves exactly one piece available at this moment: the stocked
     * quantity becomes what earlier orders and holds of the run have
     * reserved, plus one, since a plain `set(1)` under two reservations is
     * a sold-out piece.
     */
    leaveOne: async () => {
      const level = (await levels()).find((candidate) => candidate.location_id === location_id)!
      return set(level.reserved_quantity + 1)
    },
  }
}
