import {
  CLIENT_IP_HEADER,
  OrderViewResponse,
  TURNSTILE_TOKEN_HEADER,
  istDate,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { checkoutSteps } from "../helpers/cart"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { capturedOnDelivery, orderPlacer, shipOrder } from "../helpers/orders"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(120 * 1000)

// The store's own cases for the order view (ADR 0101): the route that answers an order to its own
// customer, and Medusa's own order routes, closed to everyone else. A piece costs ₹750 here, and
// delivery ₹99 below ₹1,500. The parcel's cases ship a piece of the catalog helper's, which has the
// HSN code and the facts an invoice needs, through the Order operations widget's route against the
// fake Shiprocket (ADR 0141): packed, with the phone confirmation, the invoice, the AWB and the
// courier's tracking page, then delivered on the operator's own Mark as delivered. The courier's
// scans, and the last status they leave on the parcel, are courier.spec.ts's (ADR 0143).

type Caller = { headers: Record<string, string> }

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process, and
// sends a shipment's calls on to the fake Shiprocket.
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

    /** A cash order of Asha's for a piece Create shipment can invoice: its id, and Asha. */
    async function shippableOrder() {
      const container = getContainer()
      const { publishableKey } = await setupStore(container)
      const headers = { "x-publishable-api-key": String(publishableKey) }
      const piece = await createPiece(container, await catalogFixture(container), {
        handle: "order-view-stole",
        title: "Kantha stole",
        sku: "KANTHA-STO-001",
        price: 1250,
      })
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: regions } = await query.graph({ entity: "region", fields: ["id"] })
      const owner = await accountHolder(api, headers)
      const { placedCod } = orderPlacer({ api, headers, regionId: regions[0]!.id })
      const id = await placedCod([{ piece }], "700029", owner)
      return { id, asha: { headers: { ...headers, ...owner } } }
    }

    /** The order's view as its page reads it, each step as its name, state and day. */
    async function stepsOf(id: string, caller: Caller) {
      const order = OrderViewResponse.parse((await view(id, caller)).data)
      return {
        order,
        steps: order.steps.map(({ step, state, done_on }) => [step, state, done_on]),
      }
    }

    /** The id of the order's one fulfilment. */
    async function fulfilmentOf(id: string): Promise<string> {
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["fulfillments.id"],
        filters: { id },
      })
      return data[0]!.fulfillments![0]!.id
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
        // The store records the cash itself at the delivery. Admin's button waits for it (ADR 0171).
        await capturePaymentWorkflow(getContainer()).run({ input: { payment_id: payment } })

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

    describe("the parcel", () => {
      it("carries the AWB and the tracking page from the moment Create shipment books it, packed that day with the call done, and delivered on the operator's own Mark as delivered", async () => {
        const { id, asha } = await shippableOrder()
        const admin = await operator()
        const today = istDate(new Date())

        const booked = await shipOrder(api, admin.headers, id, { cod_confirmed: true })
        expect(booked.status).toBe(200)

        const packed = await stepsOf(id, asha)
        expect(packed.order).toMatchObject({
          stage: "packed",
          cod_confirmed_at: expect.any(String),
          invoice: { number: expect.stringMatching(/^AK\/\d{2}-\d{2}\/\d{6}$/), status: "issued" },
        })
        const awb = packed.order.parcel?.awb
        expect(packed.order.parcel).toEqual({
          awb: expect.any(String),
          tracking_url: `https://shiprocket.co/tracking/${awb}`,
          last_status: null,
        })
        expect(packed.steps).toEqual([
          ["placed", "done", today],
          ["confirmed", "done", today],
          ["packed", "done", today],
          ["shipped", "current", null],
          ["delivered", "upcoming", null],
        ])
        // The account's list says the same of the order as its page.
        const { data: list } = await api.get("/store/customers/me/orders", asha)
        expect(list.orders[0]).toMatchObject({
          id,
          order: { stage: "packed", parcel: packed.order.parcel },
        })

        // A parcel that no scan told of is marked as shipped first (ADR 0171).
        const parcel = `/admin/orders/${id}/fulfillments/${await fulfilmentOf(id)}`
        const { data: lines } = await api.get(`/admin/orders/${id}?fields=items.id`, admin)
        const items = [{ id: lines.order.items[0].id, quantity: 1 }]
        await api.post(`${parcel}/shipments`, { items, labels: [] }, admin)
        const marked = await api.post(`${parcel}/mark-as-delivered`, {}, { ...admin, ...answered })
        expect(marked.status).toBe(200)

        // Delivered with no courier scan: the way is done, and the parcel stays.
        const delivered = await stepsOf(id, asha)
        expect(delivered.order.stage).toBe("delivered")
        expect(delivered.order.parcel).toEqual(packed.order.parcel)
        expect(delivered.steps).toEqual([
          ["placed", "done", today],
          ["confirmed", "done", today],
          ["packed", "done", today],
          ["shipped", "done", today],
          ["delivered", "done", today],
        ])
        // The courier's cash is captured on delivery, after Mark as delivered answers.
        await capturedOnDelivery(getContainer(), id)
      })

      it("has no parcel and nothing packed while a shipment waits for its phone confirmation", async () => {
        const { id, asha } = await shippableOrder()

        const refused = await shipOrder(api, (await operator()).headers, id)
        expect(refused.status).toBeGreaterThanOrEqual(400)

        const { order, steps } = await stepsOf(id, asha)
        expect(order).toMatchObject({ stage: "placed", cod_confirmed_at: null, parcel: null })
        expect(steps.map(([step, state]) => [step, state])).toEqual([
          ["placed", "done"],
          ["confirmed", "current"],
          ["packed", "upcoming"],
          ["shipped", "upcoming"],
          ["delivered", "upcoming"],
        ])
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
