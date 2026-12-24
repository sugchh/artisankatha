import { CLIENT_IP_HEADER, TURNSTILE_TOKEN_HEADER, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// A bag that waited (ADRs 0083 and 0173), on the booted backend: what Pay and Place order do with one
// whose prices moved since it was filled, or whose piece the operator took off the shop. Medusa keeps on
// each line the price it was put in the bag at.

const KOLKATA = "700029"
/** The two ways to pay, each of which starts on the one route. */
const WAYS = ["razorpay", "cod"] as const

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "old-bag",
  testSuite: ({ api, getContainer }) => {
    describe("a bag that waited", () => {
      let container: MedusaContainer
      let admin: Record<string, string>
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let regionId: string
      let place: OrderPlacer
      let operator: ReturnType<typeof operatorOf>
      let pieces = 0

      const piece = async (price: number) => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `waiting-piece-${pieces}`,
          title: `Kantha stole ${pieces}`,
          sku: `KANTHA-OLD-${String(pieces).padStart(3, "0")}`,
          price,
          stocked: 10,
        })
      }
      /** The operator gives a piece another price in Admin. */
      const priced = (one: CreatedPiece, amount: number) =>
        operator.pressed(`/admin/products/${one.product_id}/variants/${one.variant_id}`, {
          prices: [{ currency_code: "inr", amount }],
        })

      type Bag = Awaited<ReturnType<OrderPlacer["deliveredBag"]>>
      const bagOf = async (...lines: Parameters<OrderPlacer["deliveredBag"]>[0]) =>
        place.deliveredBag(lines, KOLKATA, await accountHolder(api, storefront))
      /** Pay or Place order pressed for a bag with the total, in rupees, that its page shows. */
      const press = async ({ cartId, as }: Bag, provider: (typeof WAYS)[number], total: number) => {
        const from = { [CLIENT_IP_HEADER]: clientIp(), [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN }
        const { status, data } = await api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: toPaise(total) },
          { headers: { ...as.headers, ...from }, validateStatus: () => true }
        )
        return { status, data, code: data?.code as string | undefined }
      }
      /** A write of the storefront's to the bag, whatever it answers. */
      const written = async ({ cartId, as }: Bag, path: string, body: object) => {
        const config = { ...as, validateStatus: () => true }
        const { status, data } = await api.post(`/store/carts/${cartId}${path}`, body, config)
        return { status, code: data?.code as string | undefined }
      }
      /** What the bag comes to, as its page reads it. */
      const totalOf = async ({ cartId, as }: Bag): Promise<number> =>
        (await api.get(`/store/carts/${cartId}?fields=total`, as)).data.cart.total

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
      })

      beforeEach(() => razorpay.reset())

      // The emails and the alert of an order, before the runner takes the database away.
      afterEach(() => eventsHaveRun())

      /** The payment attempts of a bag, each of which held its pieces. */
      const attemptsOf = ({ cartId }: Bag) =>
        container
          .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
          .listPaymentAttempts({ cart_id: cartId })

      /** The operator takes a piece off the shop, each way that Admin has. */
      const takenOff = {
        unpublished: ({ product_id }: CreatedPiece) =>
          operator.pressed(`/admin/products/${product_id}`, { status: "draft" }),
        "out of the shop's channel": ({ product_id }: CreatedPiece) =>
          operator.pressed(`/admin/sales-channels/${fixture.storefront_channel_id}/products`, {
            remove: [product_id],
          }),
        deleted: ({ product_id }: CreatedPiece) =>
          api.delete(`/admin/products/${product_id}`, { headers: admin }),
        "without its variant": ({ product_id, variant_id }: CreatedPiece) =>
          api.delete(`/admin/products/${product_id}/variants/${variant_id}`, { headers: admin }),
        "without a price": ({ product_id, variant_id }: CreatedPiece) =>
          operator.pressed(`/admin/products/${product_id}/variants/${variant_id}`, { prices: [] }),
      } as const
      const EVERY_WAY_OFF = Object.keys(takenOff) as (keyof typeof takenOff)[]

      describe("while its prices moved", () => {
        it("is refused once with today's total, dearer or cheaper, online and in cash, and the next press goes through at it", async () => {
          for (const [then, now] of [
            [799, 1499],
            [1499, 799],
          ] as const) {
            for (const provider of WAYS) {
              const one = await piece(then)
              const bag = await bagOf({ piece: one })
              expect(bag.total).toBe(then + 99)
              await priced(one, now)

              const refused = await press(bag, provider, bag.total)
              const shown = await totalOf(bag)
              const taken = await press(bag, provider, now + 99)

              expect({
                ...{ provider, status: refused.status, code: refused.code, shown },
                ...{ then: taken.status, amount: taken.data.amount_paise },
              }).toEqual({
                ...{ provider, status: 409, code: "total_changed", shown: now + 99 },
                ...{ then: 200, amount: toPaise(now + 99) },
              })
            }
          }
        })
      })

      describe("with a piece that the operator took off the shop", () => {
        it("is refused before anything is held, online and in cash, and pays for the rest once the piece is out of it", async () => {
          for (const way of EVERY_WAY_OFF) {
            for (const provider of WAYS) {
              const [gone, kept] = [await piece(999), await piece(649)]
              const bag = await bagOf({ piece: gone }, { piece: kept })
              expect(bag.total).toBe(1648)
              await takenOff[way](gone)

              const refused = await press(bag, provider, bag.total)
              const held = await attemptsOf(bag)
              const { data } = await api.get(`/store/carts/${bag.cartId}?fields=*items`, bag.as)
              const line = data.cart.items.find(
                (item: { variant_id: string }) => item.variant_id === gone.variant_id
              )
              await api.delete(`/store/carts/${bag.cartId}/line-items/${line.id}`, bag.as)
              const taken = await press(bag, provider, 748)

              expect({
                ...{ way, provider, status: refused.status, code: refused.code },
                ...{ held: held.length, then: taken.status, amount: taken.data.amount_paise },
              }).toEqual({
                ...{ way, provider, status: 400, code: "insufficient_inventory" },
                ...{ held: 0, then: 200, amount: 74_800 },
              })
            }
          }
        })

        it("is refused in the same words where the shopper gives it another address, or signs in with it", async () => {
          const REFUSED = { status: 400, code: "insufficient_inventory" }
          for (const way of EVERY_WAY_OFF) {
            const gone = await piece(999)
            const bag = await bagOf({ piece: gone })
            const guest = await api.post(
              "/store/carts",
              { region_id: regionId, items: [{ variant_id: gone.variant_id, quantity: 1 }] },
              { headers: storefront }
            )
            await takenOff[way](gone)

            const moved = checkoutAddress({ city: "Howrah", postal_code: "711101" })
            expect({
              ...{ way, moved: await written(bag, "", { shipping_address: moved }) },
              signedIn: await written({ ...bag, cartId: guest.data.cart.id }, "/customer", {}),
            }).toEqual({ way, moved: REFUSED, signedIn: REFUSED })
          }
        })

        it("stays the shopper's who is paying for it: another press answers the same attempt, and the payment makes the order", async () => {
          for (const way of [
            "unpublished",
            "out of the shop's channel",
            "without a price",
          ] as const) {
            const gone = await piece(999)
            const owner = await accountHolder(api, storefront)
            const paying = await place.pressedPay([{ piece: gone }], KOLKATA, owner)
            await takenOff[way](gone)

            // As Pay does: the address again, then the press.
            const address = checkoutAddress({ city: "Kolkata", postal_code: KOLKATA })
            const kept = await written(paying, "", { shipping_address: address })
            const again = await press(paying, "razorpay", paying.total)
            const { confirmed } = await paying.pay()

            expect({
              ...{ way, kept: kept.status, again: again.data.attempt_id, then: confirmed.status },
              amount: confirmed.amount_paise,
            }).toEqual({
              ...{ way, kept: 200, again: paying.started.attempt_id, then: "converted" },
              amount: 109_800,
            })
          }
        })
      })
    })
  },
})
