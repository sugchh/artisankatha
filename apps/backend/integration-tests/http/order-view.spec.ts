import {
  CLIENT_IP_HEADER,
  OrderViewResponse,
  TURNSTILE_TOKEN_HEADER,
  istDate,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { signInOperator } from "../helpers/admin"
import { checkoutSteps } from "../helpers/cart"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(120 * 1000)

// The store's own cases for the order view (ADR 0101): the route that answers an order to its own
// customer, and Medusa's own order routes, closed to everyone else. A piece costs ₹750 here, and
// delivery ₹99 below ₹1,500.

type Caller = { headers: Record<string, string> }

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "order-view",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor } = checkoutSteps({ api, getContainer })
    const answered = { validateStatus: () => true }

    /** A cash order of Asha's, placed as Place order places it; its id, and the callers. */
    async function ashasOrder() {
      const { cart, key } = await cartToPayFor()
      const asha = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
      await api.post(`/store/carts/${cart}/customer`, {}, asha)
      const body = { provider: "cod", total_paise: 84_900 }
      const from = {
        headers: {
          ...asha.headers,
          [CLIENT_IP_HEADER]: clientIp(),
          [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
        },
      }
      const { data } = await api.post(`/store/carts/${cart}/payment-attempts`, body, from)
      const bela = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
      return { id: data.order.id as string, key, asha, bela }
    }

    /** The order's view, as the order's page asks for it. */
    function view(id: string, caller: Caller) {
      return api.get(`/store/customers/me/orders/${id}`, { ...caller, ...answered })
    }

    /** The operator's headers, signed in to Admin. */
    async function operator() {
      return { headers: await signInOperator(getContainer(), api) }
    }

    /** The id of the order's one payment. */
    async function paymentOf(id: string): Promise<string> {
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["payment_collections.payments.id"],
        filters: { id },
      })
      return data[0]!.payment_collections![0]!.payments![0]!.id
    }

    describe("the order view", () => {
      it("answers its own customer the order: its piece, address, way to pay, sums and steps", async () => {
        const { id, asha } = await ashasOrder()

        const { status, data } = await view(id, asha)

        expect(status).toBe(200)
        expect(OrderViewResponse.parse(data)).toEqual(data)
        expect(data).toMatchObject({
          stage: "placed",
          payment_method: "cod",
          cod_confirmed_at: null,
          items: [
            {
              title: "Sky Blue Floral Diary",
              option: null,
              quantity: 1,
              unit_paise: 75_000,
              total_paise: 75_000,
              included: [],
              made_to_order: false,
              returnable: true,
            },
          ],
          address: { first_name: "Asha", city: "Kolkata", postal_code: "700029" },
          totals: {
            subtotal_paise: 75_000,
            discount_paise: 0,
            delivery_paise: 9_900,
            total_paise: 84_900,
          },
          // The delivery promise the payment attempt froze on the cart (ADR 0137).
          promise: {
            dispatch_by: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            window_start: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            window_end: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            computed_at: expect.any(String),
          },
          parcel: null,
          invoice: null,
          refunds: [],
        })
        // The phone confirmation comes before packing, and nothing is packed yet.
        expect(
          data.steps.map(({ step, state }: { step: string; state: string }) => [step, state])
        ).toEqual([
          ["placed", "done"],
          ["confirmed", "current"],
          ["packed", "upcoming"],
          ["shipped", "upcoming"],
          ["delivered", "upcoming"],
        ])
      })

      it("answers 404 to another account, as to an order that doesn't exist, and 401 with no token", async () => {
        const { id, key, bela } = await ashasOrder()

        const other = await view(id, bela)
        const none = await view("order_01JZZZZZZZZZZZZZZZZZZZZZZZ", bela)
        const anyone = await view(id, key)

        expect([other.status, none.status, anyone.status]).toEqual([404, 404, 401])
        expect(other.data.message).toBe(none.data.message.replace(/order_\w+/, id))
      })

      it("keeps the total at what was charged, and names each refund with its day", async () => {
        const { id, asha } = await ashasOrder()
        const payment = await paymentOf(id)
        const admin = await operator()
        await api.post(`/admin/payments/${payment}/capture`, {}, admin)

        await api.post(
          `/admin/payments/${payment}/refund`,
          { amount: 100, note: "412345678901" },
          admin
        )

        const { data } = await view(id, asha)
        expect(data.totals.total_paise).toBe(84_900)
        expect(data.refunds).toEqual([{ amount_paise: 10_000, started_on: istDate(new Date()) }])
      })

      it("says an order the operator cancels is cancelled, with no step current", async () => {
        const { id, asha } = await ashasOrder()

        await api.post(`/admin/orders/${id}/cancel`, {}, await operator())

        const { data } = await view(id, asha)
        expect(data.stage).toBe("cancelled")
        expect(data.steps.some(({ state }: { state: string }) => state === "current")).toBe(false)
      })
    })

    describe("Medusa's own order routes", () => {
      it("answer an order to its own customer, and 404 to another account or to no account", async () => {
        const { id, key, asha, bela } = await ashasOrder()
        const read = (caller: Caller) => api.get(`/store/orders/${id}`, { ...caller, ...answered })

        const [own, other, anyone] = await Promise.all([read(asha), read(bela), read(key)])

        expect(own.status).toBe(200)
        expect(own.data.order.id).toBe(id)
        expect([other.status, anyone.status]).toEqual([404, 404])
      })

      it("refuse another account every transfer route of the order", async () => {
        const { id, bela } = await ashasOrder()

        const statuses = await Promise.all(
          ["request", "accept", "decline", "cancel"].map(async (step) => {
            const path = `/store/orders/${id}/transfer/${step}`
            return (await api.post(path, {}, { ...bela, ...answered })).status
          })
        )

        expect(statuses).toEqual([404, 404, 404, 404])
      })
    })
  },
})
