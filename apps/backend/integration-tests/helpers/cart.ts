import { CASH_ON_DELIVERY } from "@artisankatha/shared"
import { Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import type { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"

/** What the test runner gives a suite: `api` sends requests, and the container holds the modules. */
type Suite = Parameters<Parameters<typeof medusaIntegrationTestRunner>[0]["testSuite"]>[0]

const ADDRESS = {
  first_name: "Asha",
  last_name: "Rao",
  phone: "+919876543210",
  address_1: "Flat 4B",
  address_2: "12 Lake Road",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700019",
  country_code: "in",
}

/** The steps of a checkout, for the tests of every way to pay. */
export function checkoutSteps({ api, getContainer }: Pick<Suite, "api" | "getContainer">) {
  /** A cart with one piece, an address and a way to deliver: all but the payment. */
  async function cartToPayFor(price = 750) {
    const container = getContainer()
    const { publishableKey } = await setupStore(container)
    const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
    const { result: pieces } = await createProductsWorkflow(container).run({
      input: {
        products: [
          {
            title: "Sky Blue Floral Diary",
            status: ProductStatus.PUBLISHED,
            options: [{ title: "Default", values: ["Default"] }],
            variants: [
              {
                title: "Default",
                options: { Default: "Default" },
                manage_inventory: false,
                prices: [{ currency_code: "inr", amount: price }],
              },
            ],
            sales_channels: [{ id: channel.id }],
          },
        ],
      },
    })

    const key = { headers: { "x-publishable-api-key": publishableKey } }
    const { regions } = (await api.get("/store/regions", key)).data
    const region: string = regions[0].id
    const variant: string = pieces[0].variants[0].id
    return { cart: await cartOf(variant, 1, region, key), key, region, variant }
  }

  /** A cart of this many pieces, with an address and a way to deliver. */
  async function cartOf(variant: string, quantity: number, region: string, key: object) {
    const items = [{ variant_id: variant, quantity }]
    const opened = await api.post("/store/carts", { region_id: region, items }, key)
    const cart: string = opened.data.cart.id
    await api.post(`/store/carts/${cart}`, { shipping_address: ADDRESS }, key)
    const { shipping_options } = (await api.get(`/store/shipping-options?cart_id=${cart}`, key))
      .data
    const method = { option_id: shipping_options[0].id }
    await api.post(`/store/carts/${cart}/shipping-methods`, method, key)
    return cart
  }

  /** Asks Medusa to turn the cart into an order. A refusal is answered, not thrown. */
  async function complete(cart: string, key: object) {
    const refused = (error: { response: unknown }) => error.response
    const answer = await api.post(`/store/carts/${cart}/complete`, {}, key).catch(refused)
    return answer as {
      status: number
      data: { type?: string; message?: string; order: { id: string } }
    }
  }

  return { cartToPayFor, cartOf, complete }
}

/** Opens the cart's payment collection, and asks for a session with the cash provider. */
export async function payInCash(api: Suite["api"], cart: string, config: object) {
  const { data } = await api.post("/store/payment-collections", { cart_id: cart }, config)
  const sessions = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`
  await api.post(sessions, { provider_id: CASH_ON_DELIVERY }, config)
}
