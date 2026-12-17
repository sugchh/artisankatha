import {
  CLIENT_IP_HEADER,
  TURNSTILE_TOKEN_HEADER,
  toPaise,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { DELIVERIES, orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(600_000)

// Checking out signed in only (04 TMA.8, D.7, E.4.7; ADR-226 decisions 5 and
// 11). The storefront's signed-in checkout sends the cart no email: signing
// in moves the bag to the account through Medusa's cart transfer, which
// gives it the account's email, so Medusa's lookup by email never moves it
// onto a guest record of the same email from before launch, and the order is
// the account's. The backend holds the rule too: a payment attempt, prepaid
// or cash on delivery, for a bag whose customer has no account is refused
// with `sign_in_required` and holds nothing.

type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

const KOLKATA = "700029"

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "account-checkout",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("checking out signed in only", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let regionId: string
      let piece: CreatedPiece
      let placedCod: OrderPlacer["placedCod"]

      const query = () => container.resolve(ContainerRegistrationKeys.QUERY)
      const customersOf = (email: string) =>
        container
          .resolve(Modules.CUSTOMER)
          .listCustomers({ email }, { select: ["id", "has_account"] })

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await query().graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        ;({ placedCod } = orderPlacer({ api, headers, regionId }))
        piece = await createPiece(container, await catalogFixture(container), {
          handle: "account-checkout-basket",
          title: "Sabai grass basket",
          sku: "SABAI-BAS-002",
          price: 950,
          stocked: 10,
        })
      })

      it("moves the bag to the account, never to a guest record of the same email, and the order is the account's", async () => {
        const { email } = shopper()
        // Before launch, a guest checkout gave a bag this email, which made a guest record of it.
        await api.post("/store/carts", { region_id: regionId, email }, { headers })
        const [guest] = await customersOf(email)
        expect(guest).toMatchObject({ has_account: false })

        const owner = await accountHolder(api, headers, email)
        const account = (await customersOf(email)).find((customer) => customer.has_account)!
        const orderId = await placedCod([{ piece }], KOLKATA, owner)

        const { data: orders } = await query().graph({
          entity: "order",
          fields: ["customer_id", "email"],
          filters: { id: orderId },
        })
        expect(orders[0]).toMatchObject({ customer_id: account.id, email })
        const { data: links } = await query().graph({
          entity: "order_cart",
          fields: ["cart_id"],
          filters: { order_id: orderId },
        })
        const { data: carts } = await query().graph({
          entity: "cart",
          fields: ["customer_id", "email"],
          filters: { id: links[0]!.cart_id },
        })
        expect(carts[0]).toMatchObject({ customer_id: account.id, email })
        const { data: guestOrders } = await query().graph({
          entity: "order",
          fields: ["id"],
          filters: { customer_id: guest!.id },
        })
        expect(guestOrders).toEqual([])
      })

      // A bag before Sign in: a cart made with an email ties to a guest record, and answers nobody
      // here (ADR 0098), so the bag has no email.
      it("refuses a payment attempt, prepaid or cash on delivery, for a bag whose customer has no account", async () => {
        const who = shopper()
        const { data: created } = await api.post(
          "/store/carts",
          { region_id: regionId },
          { headers }
        )
        const cartId: string = created.cart.id
        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: piece.variant_id, quantity: 1 },
          { headers }
        )
        const delivery = checkoutAddress({
          ...DELIVERIES[KOLKATA],
          postal_code: KOLKATA,
          phone: who.phone,
        })
        await api.post(
          `/store/carts/${cartId}`,
          { shipping_address: delivery, billing_address: delivery },
          { headers }
        )
        const { data: listing } = await api.get(`/store/shipping-options?cart_id=${cartId}`, {
          headers,
        })
        await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: listing.shipping_options[0].id },
          { headers }
        )

        const { data: shown } = await api.get(`/store/carts/${cartId}`, { headers })
        const total_paise = toPaise(Number(shown.cart.total))
        const start = (provider: PaymentProvider) =>
          api.post(
            `/store/carts/${cartId}/payment-attempts`,
            { provider, total_paise },
            {
              headers: {
                ...headers,
                [CLIENT_IP_HEADER]: clientIp(),
                [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
              },
              validateStatus: () => true,
            }
          )
        for (const provider of ["razorpay", "cod"] as const) {
          const refused = await start(provider)
          expect([provider, refused.status, refused.data.code]).toEqual([
            provider,
            403,
            "sign_in_required",
          ])
        }
        const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])
      })
    })
  },
})
