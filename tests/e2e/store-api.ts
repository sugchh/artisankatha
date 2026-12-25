import { expect, type APIRequestContext } from "@playwright/test"

import type { AdminApi, Json } from "./admin-api"
import { freshMobile, registerCiShopper, signInShopper } from "./ci-shopper"
import {
  BACKEND,
  CLIENT_IP_HEADER,
  FAKES,
  TURNSTILE_TEST_TOKEN,
  TURNSTILE_TOKEN_HEADER,
  freshAddress,
  publishableKey,
} from "./stack/addresses"

// The backend's Store API as a browser test calls it to have an order already placed, as Admin's
// Order operations journey needs one: the routes the storefront's server calls, with the
// publishable key, signed in as a new shopper named Test (ci-shopper.ts), since checking out needs
// an account (ADR 0092). The old store's store-api.ts, which signed in its one CI customer: here
// each order is a shopper's own. The bag, its address at a PIN code the fake Shiprocket serves,
// its Standard delivery, then cash on delivery in one request to the store's own route (ADR 0100),
// with the security check's token, which the stack's fake Cloudflare vouches for (ADR 0135). Or paid
// online: the press starts the payment, the stack's fake Razorpay plays the shopper who pays it, and the
// confirm that the checkout sends then makes the order (ADR 0137).

const KOLKATA = "700029"

/**
 * An order a shopper placed: its id, its number, the shopper's email, and the shopper's token, for
 * a browser that reads the order on the account's pages.
 */
export type PlacedOrder = Readonly<{ id: string; display_id: number; email: string; token: string }>

type Handles = readonly [string, ...string[]]

/** A cash order for one of each piece, placed through the Store API by a new shopper. */
export function placeCodOrder(
  api: AdminApi,
  request: APIRequestContext,
  ...handles: Handles
): Promise<PlacedOrder> {
  return placeOrder(api, request, "cod", handles)
}

/** The same order, paid online. */
export function placePaidOrder(
  api: AdminApi,
  request: APIRequestContext,
  ...handles: Handles
): Promise<PlacedOrder> {
  return placeOrder(api, request, "razorpay", handles)
}

/** A payment attempt's answer, as far as this reads it. */
type Attempt = Readonly<{
  attempt_id: string
  razorpay: { order_id: string } | null
  order: { id: string } | null
}>

async function placeOrder(
  api: AdminApi,
  request: APIRequestContext,
  provider: "cod" | "razorpay",
  handles: Handles
): Promise<PlacedOrder> {
  const credentials = await registerCiShopper(request)
  const token = await signInShopper(request, credentials)
  const key = { "x-publishable-api-key": publishableKey() }
  const owner = { ...key, authorization: `Bearer ${token}` }
  const store = async (path: string, data?: Json, headers: Record<string, string> = owner) => {
    const url = `${BACKEND}${path}`
    const response = data
      ? await request.post(url, { headers, data })
      : await request.get(url, { headers })
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true)
    return (await response.json()) as Json
  }

  // A bag from before Sign in, which signing in moves to the account.
  const { regions } = (await store("/store/regions", undefined, key)) as { regions: Json[] }
  const { cart } = (await store("/store/carts", { region_id: regions[0]!.id }, key)) as {
    cart: { id: string }
  }
  await store(`/store/carts/${cart.id}/customer`, {})
  for (const handle of handles) {
    const { products } = (await store(`/store/products?handle=${handle}&fields=variants.id`)) as {
      products: { variants: { id: string }[] }[]
    }
    await store(`/store/carts/${cart.id}/line-items`, {
      variant_id: products[0]!.variants[0]!.id,
      quantity: 1,
    })
  }
  // The address as the checkout writes it, the only shape the backend takes (ADR 0099), with a
  // mobile number of the shopper's own, since a press of Pay holds pieces for one phone at a time.
  const address = {
    first_name: "Asha",
    last_name: "Sen",
    phone: `+91${freshMobile()}`,
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    city: "Kolkata",
    province: "in-wb",
    postal_code: KOLKATA,
    country_code: "in",
    metadata: { v: 1, landmark: null },
  }
  await store(`/store/carts/${cart.id}`, { shipping_address: address, billing_address: address })
  const { shipping_options } = (await store(`/store/shipping-options?cart_id=${cart.id}`)) as {
    shipping_options: { id: string }[]
  }
  const { cart: delivered } = (await store(`/store/carts/${cart.id}/shipping-methods`, {
    option_id: shipping_options[0]!.id,
  })) as { cart: { total: number } }

  // The total the checkout shows, in paise, as Place order sends it, from an address of its own.
  let placed = (await store(
    `/store/carts/${cart.id}/payment-attempts`,
    { provider, total_paise: Math.round(Number(delivered.total) * 100) },
    { ...owner, [CLIENT_IP_HEADER]: freshAddress(), [TURNSTILE_TOKEN_HEADER]: TURNSTILE_TEST_TOKEN }
  )) as Attempt
  if (placed.razorpay) {
    const paying = `${FAKES}/razorpay/_fake/orders/${placed.razorpay.order_id}/pay`
    expect((await request.post(paying, { data: { scenario: "paid" } })).ok()).toBe(true)
    placed = (await store(`/store/payment-attempts/${placed.attempt_id}/confirm`, {})) as Attempt
  }
  expect(placed.order, "the order was placed").not.toBeNull()
  const { order } = (await api.get(`/admin/orders/${placed.order!.id}?fields=id,display_id`)) as {
    order: { id: string; display_id: number }
  }
  return { id: order.id, display_id: order.display_id, email: credentials.email, token }
}
