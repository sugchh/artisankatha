import { expect, type APIRequestContext } from "@playwright/test"

// The backend's Admin API as the browser tests call it: signed in as the operator that
// stack/backend.sh makes with `medusa user`, with the token Admin's own sign-in page gets. The
// revalidate journey changes a piece through it. The address and the password belong to the
// tests' own database, artisankatha_e2e, which each run makes empty. The buy row's journeys
// change a piece's stock through it, and put it back.

/** An Admin user's sign-in: their address and password. */
type AdminLogin = Readonly<{ email: string; password: string }>

export const OPERATOR: AdminLogin = {
  email: "e2e-operator@artisankatha.test",
  password: "e2e-operator-password-not-for-production",
}

export type Json = Record<string, unknown>

/** Signs the operator in to the Admin API, and answers each call's JSON. Any other status fails. */
export async function adminApi(request: APIRequestContext) {
  const signIn = await request.post("/auth/user/emailpass", { data: OPERATOR })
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
