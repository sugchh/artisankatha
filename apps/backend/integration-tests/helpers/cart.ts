import { CASH_ON_DELIVERY, TURNSTILE_TOKEN_HEADER, toPaise } from "@artisankatha/shared"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import type { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { startPaymentAttemptWorkflow } from "../../src/workflows/checkout/start-payment-attempt"
import { checkoutAddress } from "./address"
import { PASSING_TOKEN } from "./turnstile"

/** What the test runner gives a suite: `api` sends requests, and the container holds the modules. */
type Suite = Parameters<Parameters<typeof medusaIntegrationTestRunner>[0]["testSuite"]>[0]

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

    // The piece's facts, every one its default but its GST class: cash allowed. A piece with no
    // facts takes no cash (ADR 0114), and one with no GST class can't be taxed (ADR 0117).
    await upsertProductDetailsWorkflow(container).run({
      input: { product_id: pieces[0].id, details: { gst_rate_class: "flat_5" } },
    })

    const key = { headers: { "x-publishable-api-key": publishableKey } }
    const { regions } = (await api.get("/store/regions", key)).data
    const region: string = regions[0].id
    const variant: string = pieces[0].variants[0].id
    const product: string = pieces[0].id
    return { cart: await cartOf(variant, 1, region, key), key, region, variant, product }
  }

  /** A cart of this many pieces, with an address and a way to deliver. */
  async function cartOf(variant: string, quantity: number, region: string, key: object) {
    const items = [{ variant_id: variant, quantity }]
    const opened = await api.post("/store/carts", { region_id: region, items }, key)
    const cart: string = opened.data.cart.id
    await api.post(`/store/carts/${cart}`, { shipping_address: checkoutAddress() }, key)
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

  /**
   * Holds an account's bag for a cash order through the store's own start, without its order: the
   * first half of Place order (ADR 0137), after which Medusa's own complete route makes the order.
   */
  async function holdForCash(cart: string) {
    const container = getContainer()
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "cart", fields: ["total"], filters: { id: cart } })
    const total_paise = toPaise(Number(data[0]!.total))
    const input = { cart_id: cart, provider: "cod" as const, total_paise }
    const { result } = await startPaymentAttemptWorkflow(container).run({ input })
    return result.attempt
  }

  return { cartToPayFor, cartOf, complete, holdForCash }
}

/**
 * Opens the cart's payment collection, and asks for a session with the cash provider, with the
 * security check's token that a cash session needs (ADR 0135).
 */
export async function payInCash(
  api: Suite["api"],
  cart: string,
  config: { headers?: Record<string, string> }
) {
  const { data } = await api.post("/store/payment-collections", { cart_id: cart }, config)
  const sessions = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`
  const checked = {
    ...config,
    headers: { ...config.headers, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN },
  }
  await api.post(sessions, { provider_id: CASH_ON_DELIVERY }, checked)
}
