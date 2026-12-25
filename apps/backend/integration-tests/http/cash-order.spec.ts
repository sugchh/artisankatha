import {
  CASH_ON_DELIVERY,
  CLIENT_IP_HEADER,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import { checkoutSteps, payInCash } from "../helpers/cart"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN, REFUSED_TOKEN, answerSiteverify } from "../helpers/turnstile"

jest.setTimeout(120 * 1000)

// The store's own cases for a cash-on-delivery order in one request (ADR 0100), named after the old
// checkout.spec.ts's cash cases, which checkout.spec.ts brings with the payment hold (ADR 0137). The
// route answers the payment attempt, its order among it. A piece costs ₹750 here, and delivery ₹99
// below ₹1,500. Each order asks Shiprocket's stand-in about its delivery PIN code, which chooses the
// courier's answer.
const TOTAL_PAISE = 84_900

// Delivery addresses whose PIN codes the stand-in answers: no courier delivers to Tura, couriers
// take no cash to Guwahati, and Shiprocket is down for 990503.
const TURA = checkoutAddress({ city: "Tura", province: "in-ml", postal_code: "794001" })
const GUWAHATI = checkoutAddress({ city: "Guwahati", province: "in-as", postal_code: "781001" })
const SHIPROCKET_DOWN = checkoutAddress({ postal_code: "990503" })

standInShiprocket()

type Caller = { headers: Record<string, string> }

medusaIntegrationTestRunner({
  moduleName: "cash-order",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, complete } = checkoutSteps({ api, getContainer })

    /** A cart with a piece, an address and a way to deliver, moved to Asha's account as Pay moves it. */
    async function ashasCart(price?: number) {
      const { cart, key, region, product } = await cartToPayFor(price)
      const asha = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
      await api.post(`/store/carts/${cart}/customer`, {}, asha)
      return { cart, key, asha, region, product }
    }

    /**
     * Place order's press: the total the page showed, from an address of its own, with the security
     * check's token (ADR 0135).
     */
    function press(cart: string, caller: Caller, total_paise = TOTAL_PAISE, token = PASSING_TOKEN) {
      return api.post(
        `/store/carts/${cart}/payment-attempts`,
        { provider: "cod", total_paise },
        {
          headers: {
            ...caller.headers,
            [CLIENT_IP_HEADER]: clientIp(),
            ...(token ? { [TURNSTILE_TOKEN_HEADER]: token } : {}),
          },
          validateStatus: () => true,
        }
      )
    }

    /** The orders a cart became, with how each is paid. */
    async function ordersOf(cart: string) {
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order_cart",
        fields: [
          "order.id",
          "order.payment_collections.payments.id",
          "order.payment_collections.payments.provider_id",
          "order.payment_collections.payments.amount",
          "order.payment_collections.payments.captured_at",
          "order.payment_collections.payments.data",
        ],
        filters: { cart_id: cart },
      })
      return data.map(({ order }) => order!)
    }

    describe("a cash-on-delivery order", () => {
      it("is placed in one request, with the store's own provider, authorised and not captured", async () => {
        const { cart, asha } = await ashasCart()

        const placed = await press(cart, asha)

        expect(placed.status).toBe(200)
        const [order] = await ordersOf(cart)
        expect(placed.data).toMatchObject({
          provider: "cod",
          status: "converted",
          order: { id: order.id },
        })
        expect(order.payment_collections?.[0]?.payments).toEqual([
          expect.objectContaining({
            provider_id: CASH_ON_DELIVERY,
            amount: 849,
            captured_at: null,
          }),
        ])
        const read = await api.get(`/store/orders/${order.id}?fields=payment_status`, asha)
        expect(read.data.order.payment_status).toBe("authorized")
      })

      it("answers a placement pressed twice, at once or again later, with the one order", async () => {
        const { cart, asha } = await ashasCart()

        const both = await Promise.all([press(cart, asha), press(cart, asha)])
        const later = await press(cart, asha)

        expect([...both, later].map(({ status }) => status)).toEqual([200, 200, 200])
        const [order, ...others] = await ordersOf(cart)
        expect(others).toEqual([])
        for (const { data } of [...both, later]) expect(data.order).toEqual({ id: order.id })
      })

      it("is refused with total_changed, ordering nothing, when the total moved since the page showed it", async () => {
        const { cart, asha } = await ashasCart()

        const refused = await press(cart, asha, TOTAL_PAISE - 9_900)

        expect(refused.status).toBe(409)
        expect(refused.data).toMatchObject({
          code: "total_changed",
          message: customerMessage("total_changed"),
        })
        expect(await ordersOf(cart)).toEqual([])
        // Pressed again with the total the page shows now, it is placed.
        expect((await press(cart, asha)).status).toBe(200)
      })

      it("is refused above ₹5,000 with the reason's own sentence, ordering nothing", async () => {
        const { cart, asha } = await ashasCart(5_001)

        const refused = await press(cart, asha, 500_100)

        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({
          code: "order_over_limit",
          message: customerMessage("order_over_limit"),
        })
        expect(await ordersOf(cart)).toEqual([])
      })

      it("is refused with piece_not_eligible when a piece's facts take no cash, ordering nothing", async () => {
        const { cart, asha, product } = await ashasCart()
        await upsertProductDetailsWorkflow(getContainer()).run({
          input: { product_id: product, details: { cod_eligible: false } },
        })

        const refused = await press(cart, asha)

        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({
          code: "piece_not_eligible",
          message: customerMessage("piece_not_eligible"),
        })
        expect(await ordersOf(cart)).toEqual([])
      })

      it("is refused with unserviceable_pincode where no courier delivers, ordering nothing", async () => {
        const { cart, asha } = await ashasCart()
        await api.post(`/store/carts/${cart}`, { shipping_address: TURA }, asha)

        const refused = await press(cart, asha)

        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({
          code: "unserviceable_pincode",
          message: customerMessage("unserviceable_pincode"),
        })
        expect(await ordersOf(cart)).toEqual([])
      })

      it("is refused with cod_unavailable_at_pincode where the couriers take no cash, ordering nothing", async () => {
        const { cart, asha } = await ashasCart()
        await api.post(`/store/carts/${cart}`, { shipping_address: GUWAHATI }, asha)

        const refused = await press(cart, asha)

        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({
          code: "cod_unavailable_at_pincode",
          message: customerMessage("cod_unavailable_at_pincode"),
        })
        expect(await ordersOf(cart)).toEqual([])
      })

      it("is refused with serviceability_unavailable while the courier can't be asked, ordering nothing", async () => {
        const { cart, asha } = await ashasCart()
        await api.post(`/store/carts/${cart}`, { shipping_address: SHIPROCKET_DOWN }, asha)

        const refused = await press(cart, asha)

        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({
          code: "serviceability_unavailable",
          message: customerMessage("serviceability_unavailable"),
        })
        expect(await ordersOf(cart)).toEqual([])
      })

      it("is refused where the couriers take no cash, also through Medusa's own routes", async () => {
        const { cart, asha } = await ashasCart()
        await api.post(`/store/carts/${cart}`, { shipping_address: GUWAHATI }, asha)
        await payInCash(api, cart, asha)

        const refused = await complete(cart, asha)

        expect(refused.status).toBe(422)
        expect(refused.data.message).toBe(customerMessage("cod_unavailable_at_pincode"))
        expect(await ordersOf(cart)).toEqual([])
      })

      it("is refused with sign_in_required for a bag that no signed-in account holds", async () => {
        const { cart, key } = await cartToPayFor()

        const refused = await press(cart, key)

        expect(refused.status).toBe(403)
        expect(refused.data).toMatchObject({
          code: "sign_in_required",
          message: customerMessage("sign_in_required"),
        })
        expect(await ordersOf(cart)).toEqual([])
      })

      // ADR 0135: the security check comes before the order, and a cart it refused stays as it was.
      it("is refused with turnstile_failed without the security check's token, or with one Cloudflare refuses, ordering nothing", async () => {
        const { cart, asha } = await ashasCart()

        const restoreSiteverify = answerSiteverify()
        const refused = await Promise.all([
          press(cart, asha, TOTAL_PAISE, ""),
          press(cart, asha, TOTAL_PAISE, REFUSED_TOKEN),
        ]).finally(restoreSiteverify)

        for (const answer of refused) {
          expect(answer.status).toBe(403)
          expect(answer.data).toMatchObject({
            code: "turnstile_failed",
            message: customerMessage("turnstile_failed"),
          })
        }
        expect(await ordersOf(cart)).toEqual([])
        expect((await press(cart, asha)).status).toBe(200)
      })

      it("needs the security check for a cash session through Medusa's own route too", async () => {
        const { cart, asha } = await ashasCart()
        const { data } = await api.post("/store/payment-collections", { cart_id: cart }, asha)
        const sessions = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`

        const refused = await api.post(
          sessions,
          { provider_id: CASH_ON_DELIVERY },
          { ...asha, validateStatus: () => true }
        )

        expect(refused.status).toBe(403)
        expect(refused.data).toMatchObject({ code: "turnstile_failed" })
      })

      it("answers 404 for a cart that another account holds, as for a cart that doesn't exist", async () => {
        const { cart, key } = await ashasCart()
        const bela = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }

        const answers = await Promise.all([press(cart, key), press(cart, bela)])

        expect(answers.map(({ status }) => status)).toEqual([404, 404])
        expect(answers[1]!.data.message).toBe(`Cart with id '${cart}' not found`)
        expect(await ordersOf(cart)).toEqual([])
      })

      it("counts ten presses of a cart in ten minutes, and refuses the eleventh with rate_limited", async () => {
        const { cart, asha } = await ashasCart()

        for (let pressed = 0; pressed < 10; pressed += 1) {
          expect((await press(cart, asha, 1)).status).toBe(409)
        }
        const refused = await press(cart, asha)

        expect(refused.status).toBe(429)
        expect(refused.data.code).toBe("rate_limited")
        expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0)
      })

      it("takes only the store's two ways to pay and the total in whole paise", async () => {
        const { cart, asha } = await ashasCart()
        const send = (body: object) =>
          api.post(`/store/carts/${cart}/payment-attempts`, body, {
            headers: {
              ...asha.headers,
              [CLIENT_IP_HEADER]: clientIp(),
              [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
            },
            validateStatus: () => true,
          })

        const answers = await Promise.all(
          [
            { provider: "upi", total_paise: TOTAL_PAISE },
            { provider: "cod", total_paise: "84900" },
            { provider: "cod", total_paise: TOTAL_PAISE, cart_id: cart },
          ].map(send)
        )

        expect(answers.map(({ status }) => status)).toEqual([400, 400, 400])
        expect(await ordersOf(cart)).toEqual([])
      })
    })

    describe("the region's ways to pay", () => {
      it("leave out Medusa's own system provider, so a session with it is refused", async () => {
        const { cart, key, region } = await cartToPayFor()

        const { data } = await api.get(`/store/payment-providers?region_id=${region}`, key)
        const { data: opened } = await api.post(
          "/store/payment-collections",
          { cart_id: cart },
          key
        )
        const sessions = `/store/payment-collections/${opened.payment_collection.id}/payment-sessions`
        const system = await api.post(
          sessions,
          { provider_id: "pp_system_default" },
          { ...key, validateStatus: () => true }
        )

        const ids = data.payment_providers.map(({ id }: { id: string }) => id)
        expect(ids).toContain(CASH_ON_DELIVERY)
        expect(ids).not.toContain("pp_system_default")
        expect(system.status).toBe(400)
      })
    })

    describe("a refund of a cash order", () => {
      it("records the operator's UPI transfer by its UTR alone, and refuses any other note", async () => {
        const { cart, asha } = await ashasCart()
        await press(cart, asha)
        const [order] = await ordersOf(cart)
        const payment = order.payment_collections![0]!.payments![0]!
        const operator = { headers: await signInOperator(getContainer(), api) }
        const admin = { ...operator, validateStatus: () => true }
        // The store records the cash itself at the delivery. Admin's button waits for it (ADR 0192).
        await capturePaymentWorkflow(getContainer()).run({ input: { payment_id: payment.id } })

        const upiId = await api.post(
          `/admin/payments/${payment.id}/refund`,
          { amount: 849, note: "asha@okaxis" },
          admin
        )
        const utr = await api.post(
          `/admin/payments/${payment.id}/refund`,
          { amount: 849, note: "412345678901" },
          admin
        )

        expect(upiId.status).toBe(400)
        expect(upiId.data.message).toMatch(/UTR \(12 to 22 letters and digits\)/)
        expect(utr.status).toBe(200)
        const [refunded] = await ordersOf(cart)
        expect(refunded.payment_collections![0]!.payments![0]!.data).toMatchObject({
          method: "manual_upi",
          utr: "412345678901",
        })
      })
    })
  },
})
