import {
  CASH_ON_DELIVERY,
  CLIENT_IP_HEADER,
  RAZORPAY,
  TURNSTILE_TOKEN_HEADER,
  addCalendarDays,
  customerMessage,
  istDate,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateStoresWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { signInOperator } from "../helpers/admin"
import { checkoutSteps } from "../helpers/cart"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(120 * 1000)

// Pausing ordering (ADR 0126), from the operator's save in Admin to each way a shopper could still
// order. The old store's checkout.spec.ts has one case for it, "refuses every start while ordering
// is paused, and the bag still works", which checkout.spec.ts brings with the payment hold (ADR
// 0137). Its claims are here too, for the store's own route and Medusa's. A piece costs ₹750 and
// delivery ₹99.
const TOTAL_PAISE = 84_900
const REFUSED = { code: "ordering_paused", message: customerMessage("ordering_paused") }

const razorpay = standInRazorpay()
beforeEach(() => razorpay.reset())
standInShiprocket()

type Caller = { headers: Record<string, string> }

medusaIntegrationTestRunner({
  moduleName: "ordering",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, complete } = checkoutSteps({ api, getContainer })
    const inDays = (days: number) => addCalendarDays(istDate(new Date()), days)
    const answered = { validateStatus: () => true }

    const operator = async () => ({ headers: await signInOperator(getContainer(), api) })
    const save = (body: object, caller: Caller) =>
      api.post("/admin/ordering", body, { ...caller, ...answered })

    /** The store's record, its metadata as the database holds it. */
    async function storeRecord() {
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "store", fields: ["id", "metadata"] })
      return data[0]
    }

    /** A bag to pay for, moved to an account as the checkout moves it. */
    async function accountsCart() {
      const { cart, key, variant } = await cartToPayFor()
      const shopper = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
      await api.post(`/store/carts/${cart}/customer`, {}, shopper)
      return { cart, shopper, variant }
    }

    /** Place order's or Pay's press on the store's own route (ADR 0137). */
    const press = (cart: string, { headers }: Caller, provider: "cod" | "razorpay") =>
      api.post(
        `/store/carts/${cart}/payment-attempts`,
        { provider, total_paise: TOTAL_PAISE },
        {
          headers: {
            ...headers,
            [CLIENT_IP_HEADER]: clientIp(),
            [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
          },
          ...answered,
        }
      )
    const placeCash = (cart: string, caller: Caller) => press(cart, caller, "cod")

    /** Opens the cart's payment, and asks for a session with one of the store's two providers. */
    async function startPayment(cart: string, shopper: Caller, provider_id: string) {
      const { data } = await api.post("/store/payment-collections", { cart_id: cart }, shopper)
      const path = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`
      // A cash session needs the security check's token (ADR 0135).
      const headers = { ...shopper.headers, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN }
      return api.post(path, { provider_id }, { headers, ...answered })
    }

    describe("the ordering switch", () => {
      it("is open on a new store, pauses with a day, and opens again with the day gone", async () => {
        await cartToPayFor()
        const admin = await operator()
        const { metadata: before } = await storeRecord()
        const read = async () => (await api.get("/admin/ordering", admin)).data

        expect(await read()).toEqual({ ordering: { ordering_paused: false, paused_until: null } })
        const paused = await save({ ordering_paused: true, paused_until: inDays(3) }, admin)
        expect(paused.status).toBe(200)
        expect(paused.data).toEqual({
          ordering: { ordering_paused: true, paused_until: inDays(3) },
        })
        expect(await read()).toEqual(paused.data)
        expect((await save({ ordering_paused: false }, admin)).data).toEqual({
          ordering: { ordering_paused: false, paused_until: null },
        })
        expect((await storeRecord()).metadata).toEqual(before)
      })

      it("keeps the holidays as the operator typed them", async () => {
        await cartToPayFor()
        const admin = await operator()
        const store = await storeRecord()
        const dispatch_holidays = "2026-11-08, 9 November"
        await updateStoresWorkflow(getContainer()).run({
          input: {
            selector: { id: store.id },
            update: { metadata: { ...store.metadata, dispatch_holidays } },
          },
        })

        await save({ ordering_paused: true, paused_until: null }, admin)

        expect((await storeRecord()).metadata).toEqual({
          v: 3,
          ordering_paused: true,
          dispatch_holidays,
        })
      })

      it("refuses a day that has passed and a body that is no switch, and changes nothing", async () => {
        await cartToPayFor()
        const admin = await operator()
        const before = await storeRecord()

        for (const body of [
          { ordering_paused: true, paused_until: inDays(-1) },
          { ordering_paused: true, paused_until: "12 October" },
          { ordering_paused: "yes" },
          {},
        ]) {
          expect((await save(body, admin)).status).toBe(400)
        }

        expect(await storeRecord()).toEqual(before)
      })

      it("answers an Admin user alone", async () => {
        const { shopper } = await accountsCart()

        expect((await api.get("/admin/ordering", { ...shopper, ...answered })).status).toBe(401)
        expect((await save({ ordering_paused: true, paused_until: null }, shopper)).status).toBe(
          401
        )
      })
    })

    describe("while ordering is paused", () => {
      it("refuses both ways to pay, asks Razorpay for nothing, and takes the order once it opens", async () => {
        const { cart, shopper, variant } = await accountsCart()
        const admin = await operator()
        await save({ ordering_paused: true, paused_until: inDays(3) }, admin)

        const starts = [
          await placeCash(cart, shopper),
          await press(cart, shopper, "razorpay"),
          await startPayment(cart, shopper, RAZORPAY),
          await startPayment(cart, shopper, CASH_ON_DELIVERY),
        ]
        for (const { status, data } of starts) {
          expect(status).toBe(409)
          expect(data).toMatchObject(REFUSED)
        }
        expect(razorpay.asked).toEqual([])

        // The bag still works.
        const line = { variant_id: variant, quantity: 1 }
        const added = await api.post(`/store/carts/${cart}/line-items`, line, shopper)
        expect(added.status).toBe(200)
        const [{ id }] = added.data.cart.items
        await api.post(`/store/carts/${cart}/line-items/${id}`, { quantity: 1 }, shopper)

        await save({ ordering_paused: false }, admin)
        expect((await placeCash(cart, shopper)).status).toBe(200)
      })

      it("refuses a cash session made before the pause at Medusa's own completion", async () => {
        const { cart, shopper } = await accountsCart()
        expect((await startPayment(cart, shopper, CASH_ON_DELIVERY)).status).toBe(200)
        await save({ ordering_paused: true, paused_until: null }, await operator())

        const refused = await complete(cart, shopper)

        expect(refused.status).toBe(409)
        expect(refused.data).toMatchObject(REFUSED)
      })

      it("still makes the order of an online payment that began before the pause", async () => {
        const { cart, shopper } = await accountsCart()
        expect((await press(cart, shopper, "razorpay")).status).toBe(200)
        razorpay.pay()
        await save({ ordering_paused: true, paused_until: null }, await operator())

        const { status, data } = await complete(cart, shopper)

        expect(status).toBe(200)
        expect(data).toMatchObject({ type: "order", order: { id: expect.any(String) } })
      })
    })
  },
})
