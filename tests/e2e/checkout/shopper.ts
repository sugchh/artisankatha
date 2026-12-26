import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"

import { expect, type APIRequestContext, type Page } from "@playwright/test"

import { addSessionCookie, freshMobile, registerCiShopper, signInShopper } from "../ci-shopper"
import {
  BACKEND,
  CLIENT_IP_HEADER,
  STOREFRONT,
  TURNSTILE_TEST_TOKEN,
  TURNSTILE_TOKEN_HEADER,
  freshAddress,
  publishableKey,
} from "../stack/addresses"

// A shopper whose bags, holds and cash orders are made through the Store API, as on another device of
// theirs, before or while a page of the checkout stands open (limits.spec.ts, in-view.spec.ts,
// second-tab.spec.ts), or before a browser comes back (last-order.spec.ts).

/** The repo's root, where compose.yaml names the stack's Postgres. */
const ROOT = path.resolve(__dirname, "../../..")
const run = promisify(execFile)

type Json = Record<string, unknown>

/** Where a bag goes: a PIN code whose courier takes cash at the fake Shiprocket, and one whose doesn't. */
export const KOLKATA = { city: "Kolkata", province: "in-wb", postal_code: "700029" }
export const GUWAHATI = { city: "Guwahati", province: "in-as", postal_code: "781001" }

/** The shopper's address at a place, with a mobile number that nobody else has. */
const addressAt = (place: Partial<typeof KOLKATA> = {}) => ({
  ...{ first_name: "Asha", last_name: "Sen", phone: `+91${freshMobile()}` },
  ...{ address_1: "12 Lake Road", address_2: "Southern Avenue", country_code: "in" },
  ...{ ...KOLKATA, ...place },
  metadata: { v: 1, landmark: null },
})

/** Changes rows of these bags in the stack's database, which `change` names by their ids. */
async function changeRowsOf(bags: readonly string[], change: (named: string) => string) {
  for (const id of bags) expect(id).toMatch(/^cart_[0-9A-Z]{26}$/)
  const named = bags.map((id) => `'${id}'`).join(", ")
  const psql = ["psql", "--username=postgres", "--dbname=artisankatha_e2e", "--set=ON_ERROR_STOP=1"]
  const command = `--command=${change(named)}`
  await run("docker", ["compose", "exec", "-T", "postgres", ...psql, command], { cwd: ROOT })
}

/**
 * Moves these bags' holds back in the stack's database, as hold.spec.ts ends one: the backend counts them
 * by their deadlines, and takes no more than three an hour.
 */
export async function moveHoldsBack(bags: readonly string[], minutes: number) {
  const set = `expires_at = expires_at - interval '${minutes} minutes'`
  await changeRowsOf(
    bags,
    (named) => `UPDATE payment_attempt SET ${set} WHERE cart_id IN (${named})`
  )
}

/** Has the order that a bag became placed so many hours earlier, as those hours passing would. */
export async function moveOrderBack(bag: string, hours: number) {
  const set = `created_at = created_at - interval '${hours} hours'`
  const orders = (named: string) => `SELECT order_id FROM order_cart WHERE cart_id IN (${named})`
  await changeRowsOf([bag], (named) => `UPDATE "order" SET ${set} WHERE id IN (${orders(named)})`)
}

/** A new shopper's calls to the Store API, as the storefront's server makes them, for bags of one piece. */
export async function shopperOf(request: APIRequestContext, piece: string) {
  const credentials = await registerCiShopper(request)
  const token = await signInShopper(request, credentials)
  const headers = {
    "x-publishable-api-key": publishableKey(),
    authorization: `Bearer ${token}`,
    [TURNSTILE_TOKEN_HEADER]: TURNSTILE_TEST_TOKEN,
  }
  const store = async <T = Json>(path: string, data?: Json): Promise<T> => {
    const options = { headers: { ...headers, [CLIENT_IP_HEADER]: freshAddress() } }
    const url = `${BACKEND}${path}`
    const response = data
      ? await request.post(url, { ...options, data })
      : await request.get(url, options)
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true)
    return (await response.json()) as T
  }

  /** So many of the piece, as a bag takes them. */
  async function lineOf(quantity: number) {
    const { products } = await store<{ products: { variants: { id: string }[] }[] }>(
      `/store/products?handle=${piece}&fields=variants.id`
    )
    return { variant_id: products[0]!.variants[0]!.id, quantity }
  }

  /** A bag of so many of the piece, ready to pay for: its id, and its total in rupees. */
  async function bag(quantity: number, place: Partial<typeof KOLKATA> = {}) {
    const { regions } = await store<{ regions: { id: string }[] }>("/store/regions")
    const items = [await lineOf(quantity)]
    const region_id = regions[0]!.id
    const { cart } = await store<{ cart: { id: string } }>("/store/carts", { region_id, items })
    await store(`/store/carts/${cart.id}`, { shipping_address: addressAt(place) })
    const { shipping_options } = await store<{ shipping_options: { id: string }[] }>(
      `/store/shipping-options?cart_id=${cart.id}`
    )
    const option_id = shipping_options[0]!.id
    const { cart: delivered } = await store<{ cart: { total: number } }>(
      `/store/carts/${cart.id}/shipping-methods`,
      { option_id }
    )
    return { id: cart.id, total: delivered.total }
  }

  /** The bags whose holds nobody paid for, so that each new one moves the earlier ones on. */
  const bags: string[] = []
  return {
    credentials,
    bag,
    /** Puts one more of the piece into a bag, as in another tab. */
    async addTo(cartId: string) {
      await store(`/store/carts/${cartId}/line-items`, await lineOf(1))
    },
    /** Keeps the address of the shopper's bags in the account, and answers how another page deletes it. */
    async saveAddress() {
      const saved = await store<{ customer: { addresses: { id: string }[] } }>(
        "/store/customers/me/addresses?fields=*addresses",
        addressAt()
      )
      const { id } = saved.customer.addresses[0]!
      return async () => {
        const deleted = await request.delete(`${BACKEND}/store/customers/me/addresses/${id}`, {
          headers,
        })
        expect(deleted.ok(), await deleted.text()).toBe(true)
      }
    },
    /** A cash order of one of the piece. Answers the id of the bag that it was. */
    async cashOrder(): Promise<string> {
      const { id, total } = await bag(1)
      const body = { provider: "cod", total_paise: Math.round(total * 100) }
      await store(`/store/carts/${id}/payment-attempts`, body)
      return id
    },
    /** Settles a payment that Razorpay has, as the store's own job does for a browser that said nothing. */
    async settle(attemptId: string) {
      await store(`/store/payment-attempts/${attemptId}/confirm`, {})
    },
    /** Pay pressed for a bag on another device, so many times, its window left open: when its hold ends. */
    async openPayment({ id, total }: Awaited<ReturnType<typeof bag>>, presses = 1): Promise<Date> {
      const body = { provider: "razorpay", total_paise: Math.round(total * 100) }
      const attempts: { expires_at: string }[] = []
      for (let at = 0; at < presses; at += 1) {
        attempts.push(await store(`/store/carts/${id}/payment-attempts`, body))
      }
      return new Date(attempts[0]!.expires_at)
    },
    /** Has the store give up the payment that is open for a bag, as its job does a day after nobody paid. */
    async endPayment(cartId: string) {
      const ended = "status = 'expired', end_reason = 'abandoned'"
      await changeRowsOf(
        [cartId],
        (named) => `UPDATE payment_attempt SET ${ended} WHERE cart_id IN (${named})`
      )
    },
    /** A press of Pay that nobody pays, so many minutes ago by the backend's clock. */
    async unpaidHold(minutes = 90) {
      const { id, total } = await bag(1)
      const body = { provider: "razorpay", total_paise: Math.round(total * 100) }
      await store(`/store/carts/${id}/payment-attempts`, body)
      bags.push(id)
      await moveHoldsBack(bags, minutes)
    },
    /** Signs the page's browser in as the shopper, with this bag. */
    async open(page: Page, cartId: string) {
      await addSessionCookie(page.context(), token)
      const cookie = { url: STOREFRONT, httpOnly: true, sameSite: "Lax" } as const
      await page.context().addCookies([{ ...cookie, name: "ak_cart", value: cartId }])
    },
  }
}
