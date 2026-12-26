import { setTimeout as sleep } from "node:timers/promises"

import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ChangeActionType,
  ContainerRegistrationKeys,
  Modules,
  OrderChangeType,
} from "@medusajs/framework/utils"
import { cancelOrderWorkflow, capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { overrideLongestRun } from "../../src/lib/lease"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { redisClient } from "../../src/lib/redis"
import { setupStore } from "../../src/scripts/setup-store"
import { issueInvoiceWorkflow } from "../../src/workflows/invoicing/issue-invoice"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { orderPlacer, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { inbox } from "../helpers/ses"
import { courierScan, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// An order's refunds on the booted backend (ADR 0191): Admin's Refund and Cancel order pressed as
// Admin posts them, beside a Razorpay that refuses, that doesn't answer, or that fails a refund it
// had taken, and beside a backend that dies in the middle. After each, what Razorpay gave back, what
// the order's books say, its credit notes and its emails are held against each other.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "refunds",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("an order's refunds", () => {
      let container: MedusaContainer
      let storefront: Record<string, string>
      let admin: { headers: Record<string, string> }
      let placer: OrderPlacer
      let piece: CreatedPiece
      let restoreClock: () => void = () => {}
      let offset = 0
      let sentry: ReturnType<typeof recordSentry>

      const later = (ms: number) => (offset += ms)
      /** A run of the job. The email of a refund goes by its event or by the run, whichever comes first. */
      const job = async () =>
        (await runFollowUpJob(container))?.filter(({ key }) => !key.startsWith("refund:"))

      /** An order paid online, by an account of its own: its ids, and how to read what became of it. */
      async function paidOrder(quantity = 1) {
        const { email } = shopper()
        const who = await accountHolder(api, storefront, email)
        const placed = await placer.placedPrepaid([{ piece, quantity }], KOLKATA, who)
        await eventsHaveRun()
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id", "payment_collections.payments.data"],
          filters: { id: placed.order_id },
        })
        const payment = data[0]!.payment_collections![0]!.payments![0]!
        return {
          id: placed.order_id,
          payment: String(payment.id),
          razorpay_order: placed.razorpay_order_id,
          razorpay_payment: String(payment.data!.razorpay_payment_id),
          email,
          who,
        }
      }
      type Placed = Awaited<ReturnType<typeof paidOrder>>

      /** A cash order whose cash is recorded as paid. */
      async function cashOrder(): Promise<Placed> {
        const { email } = shopper()
        const who = await accountHolder(api, storefront, email)
        const id = await placer.placedCod([{ piece }], KOLKATA, who)
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id"],
          filters: { id },
        })
        const payment = String(data[0]!.payment_collections![0]!.payments![0]!.id)
        await capturePaymentWorkflow(container).run({ input: { payment_id: payment } })
        return { id, payment, email, who, razorpay_order: "", razorpay_payment: "" }
      }

      const press = async (path: string, body: object) => {
        const answer = await api.post(path, body, { ...admin, validateStatus: () => true })
        return { status: answer.status, said: String(answer.data?.message ?? "") }
      }
      /** Admin's Refund, as its form posts it. */
      const refund = ({ payment }: Placed, amount: number, more: object = {}) =>
        press(`/admin/payments/${payment}/refund`, { amount, ...more })
      /** The same, with a refund reason chosen in the form. */
      async function refundOnPurpose(order: Placed, amount: number) {
        const { data } = await api.get("/admin/refund-reasons", admin)
        return refund(order, amount, { refund_reason_id: data.refund_reasons[0].id })
      }
      /** What a press for ₹500 reads once an answer in words said that a refund of it went (ADR 0198). */
      const askedAbout500 = {
        status: 400,
        said: expect.stringMatching(
          /^Nothing was sent\. Razorpay already made a refund of ₹500 at .+\. If you mean to send another ₹500, choose a refund reason and press Refund again\.$/
        ),
      }
      const cancel = ({ id }: Placed) => press(`/admin/orders/${id}/cancel`, {})

      /** What Razorpay gave back of an order, in rupees, a refund it failed left out. */
      const givenBack = ({ razorpay_order }: Placed) =>
        razorpay
          .refundsOf(razorpay_order)
          .filter(({ status }) => status !== "failed")
          .map(({ amount }) => amount / 100)

      /** An order's money as Medusa and Admin have it, in rupees. */
      async function books({ id }: Placed) {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: [
            "status",
            "summary.*",
            "transactions.reference",
            "transactions.amount",
            "payment_collections.payments.refunds.amount",
            "payment_collections.payments.refunds.status",
          ],
          filters: { id },
        })
        // Typed by hand: the check runs without Medusa's generated types too.
        const order = data[0] as unknown as {
          status: string
          summary: { pending_difference: unknown }
          transactions: { reference: string; amount: unknown }[]
          payment_collections: { payments: { refunds: { amount: unknown; status: string }[] }[] }[]
        }
        return {
          status: order.status,
          outstanding: Number(order.summary.pending_difference),
          transactions: order.transactions
            .filter(({ reference }) => reference === "refund")
            .map(({ amount }) => Number(amount)),
          refunds: order.payment_collections
            .flatMap(({ payments }) => payments.flatMap(({ refunds }) => refunds))
            .map(({ amount, status }) => `${status} ${Number(amount)}`),
        }
      }

      /** What the shopper's page says of the order's refunds, in rupees. */
      async function page({ id, who }: Placed) {
        const headers = { ...storefront, ...who }
        const { data } = await api.get(`/store/customers/me/orders/${id}`, { headers })
        return {
          started: data.refunds.map(
            ({ amount_paise }: { amount_paise: number }) => amount_paise / 100
          ),
          owed: (data.refund_owed_paise ?? 0) / 100,
        }
      }

      /** What the shopper's cancelled email says under its heading. */
      async function cancelledEmail({ email }: Placed) {
        const [sent] = (await inbox(email)).filter(({ subject }) => subject.includes("cancelled"))
        return String(sent?.text).replace(/\s+/g, " ")
      }

      /** The credit notes an order has, by their totals in rupees. */
      const creditNotes = async ({ id }: Placed) =>
        (
          await container
            .resolve<InvoicingModuleService>(INVOICING_MODULE)
            .listTaxDocuments(
              { order_id: id, kind: "credit_note" },
              { order: { issued_at: "ASC" } }
            )
        ).map(({ totals }) => Number(totals?.total_paise) / 100)

      /** The subjects of the emails about an order's end that its shopper got. */
      const emails = async ({ email }: Placed) =>
        (await inbox(email))
          .map(({ subject }) => subject)
          .filter((subject) => /refund|cancelled/i.test(subject))

      /** The books of an order of ₹1,598 of which ₹500 went back. */
      const books500 = {
        status: "pending",
        outstanding: 0,
        transactions: [-500],
        refunds: ["succeeded 500"],
      }

      const invoiced = ({ id }: Placed) =>
        issueInvoiceWorkflow(container).run({ input: { order_id: id } })

      beforeAll(() => {
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
      })
      beforeEach(async () => {
        container = getContainer()
        offset = 0
        razorpay.reset()
        jest
          .spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
          .mockImplementation(() => {})
        sentry = recordSentry()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = { headers: await signInOperator(container, api) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        piece = await createPiece(container, await catalogFixture(container), {
          handle: "kantha-stole",
          title: "Kantha stole",
          sku: "KANTHA-STO-001",
          price: 1499,
          stocked: 50,
        })
      })
      afterEach(async () => {
        await eventsHaveRun()
        // A case that fails halfway leaves its faults behind.
        jest.restoreAllMocks()
        await sentry.close()
      })
      afterAll(() => restoreClock())

      describe("Admin's Refund whose answer was lost", () => {
        const nobodyKnows =
          "Razorpay gave no clear answer, so nobody knows yet whether the ₹500 went. The order lists it meanwhile. The store finds out by itself, usually within 15 minutes, and Sentry tells you if it didn't go. Pressing Refund again for the same amount is safe, but don't make it in Razorpay's dashboard as well."
        /** Razorpay is away as it is asked for a refund, and makes none. */
        async function neverArrived(order: Placed, amount: number) {
          razorpay.refundMode(order.razorpay_order, "away")
          expect((await refund(order, amount)).said).toMatch(/nobody knows yet/)
          razorpay.refundMode(order.razorpay_order, "processed")
        }
        /** Razorpay makes the refund, and neither its answer nor its list reaches the store. */
        function unheard({ razorpay_order }: Placed) {
          razorpay.refundMode(razorpay_order, "unheard")
          // The press reads the list twice before it asks for the refund.
          razorpay.outage(razorpay_order, "down", 2)
        }
        const heardAgain = ({ razorpay_order }: Placed) => {
          razorpay.refundMode(razorpay_order, "processed")
          razorpay.outage(razorpay_order, "up")
        }

        it("is found at Razorpay and recorded at the first press, once, with its credit note and its email", async () => {
          const order = await paidOrder()
          await invoiced(order)
          razorpay.refundMode(order.razorpay_order, "unheard")

          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()

          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await creditNotes(order)).toEqual([500])
          expect(await emails(order)).toEqual(["We've started your ₹500 refund for order AK-1"])
        })

        it("isn't sent again by a second press, which records it, and says meanwhile that nobody knows", async () => {
          const order = await paidOrder()
          await invoiced(order)
          unheard(order)

          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: nobodyKnows,
          })
          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "Razorpay can't be reached, so nothing was sent now. Try again in a few minutes.",
          })
          expect(await books(order)).toMatchObject({ transactions: [], refunds: ["pending 500"] })
          await eventsHaveRun()
          expect([await creditNotes(order), await emails(order)]).toEqual([[], []])

          heardAgain(order)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()

          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await creditNotes(order)).toEqual([500])
          expect(await emails(order)).toEqual(["We've started your ₹500 refund for order AK-1"])
        })

        it("is made once by the second press when it never reached Razorpay, under the first one's receipt, so one that lands late is no second one", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "away")
          expect((await refund(order, 500)).said).toMatch(/^Razorpay gave no clear answer/)
          const asked = () =>
            razorpay.asked.flatMap(({ call, body }) =>
              call.endsWith("/refund") ? [String(body.receipt)] : []
            )
          const [receipt] = asked()

          razorpay.refundMode(order.razorpay_order, "processed")
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })

          expect(asked()).toEqual([receipt, receipt])
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("is recorded, and no money goes, when the next press is for another amount; the press after that sends it", async () => {
          const order = await paidOrder()
          unheard(order)
          await refund(order, 500)
          heardAgain(order)

          expect(await refund(order, 300)).toEqual({
            status: 400,
            said: "Nothing was sent now. Razorpay already held a refund of ₹500 that the store didn't know of, and the order shows it now. Press Refund again if you still want to send yours.",
          })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)

          expect(await refund(order, 300)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 300])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-500, -300] })
        })

        it("holds another amount back while it can still land, and lets it go once the job has found that it never went, and told", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "away")
          await refund(order, 500)
          razorpay.refundMode(order.razorpay_order, "processed")

          expect(await refund(order, 300)).toEqual({
            status: 400,
            said: "Nobody knows yet whether the ₹500 refund of a moment ago went, so nothing was sent now. Try again in 10 minutes.",
          })
          expect(givenBack(order)).toEqual([])

          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(await books(order)).toMatchObject({ transactions: [], refunds: [] })
          expect(await sentry.reported(order.id, "order_id")).toEqual([
            {
              label: "refund_failed",
              value:
                "The ₹500 refund pressed in Admin never reached Razorpay, so nothing went. Press Refund again if it is still to go, unless you have pressed it since",
            },
          ])
          expect(await refund(order, 300)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([300])
        })

        it("is recorded by the job from 10 minutes on, and the next press for the same amount reads so before it can send another", async () => {
          const order = await paidOrder()
          await invoiced(order)
          unheard(order)
          await refund(order, 500)
          heardAgain(order)

          later(9 * MINUTE)
          expect(await job()).toEqual([])
          later(2 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(await books(order)).toEqual(books500)
          expect(await creditNotes(order)).toEqual([500])
          expect(await emails(order)).toEqual(["We've started your ₹500 refund for order AK-1"])
          expect(await sentry.reported(order.id, "order_id")).toEqual([])
          expect(await job()).toEqual([])

          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "The ₹500 refund that hadn't gone through went after all, and the order shows it. Nothing was sent now. Reload the order. The store asks for a refund reason before it sends another ₹500.",
          })
          expect(givenBack(order)).toEqual([500])
          expect(await refund(order, 500)).toEqual(askedAbout500)
          expect(givenBack(order)).toEqual([500])
          expect(await refundOnPurpose(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 500])
        })

        it("stays open when Razorpay stops answering just as the job or a press has found it, and is recorded at the next look", async () => {
          const order = await paidOrder()
          await invoiced(order)
          unheard(order)
          await refund(order, 500)

          // The list has it, and isn't answered a second time: nobody may take it for refused.
          heardAgain(order)
          razorpay.outage(order.razorpay_order, "down", 1)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "failed" }])
          expect(await books(order)).toMatchObject({ transactions: [], refunds: ["pending 500"] })
          heardAgain(order)
          razorpay.outage(order.razorpay_order, "down", 1)
          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "Razorpay can't be reached, so nothing was sent now. Try again in a few minutes.",
          })
          expect(await books(order)).toMatchObject({ transactions: [], refunds: ["pending 500"] })

          heardAgain(order)
          later(HOUR)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await page(order)).toEqual({ started: [500], owed: 0 })
          expect(await creditNotes(order)).toEqual([500])
          expect(await emails(order)).toHaveLength(1)
        })

        it("is told to the next press, and sent no second time, when the database failed as a press or the job wrote it down", async () => {
          for (const who of ["press", "job"] as const) {
            offset = 0
            const order = await paidOrder()
            await invoiced(order)
            unheard(order)
            await refund(order, 500)
            heardAgain(order)
            jest
              .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
              .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
            if (who === "press") expect((await refund(order, 500)).status).toBe(500)
            else {
              later(11 * MINUTE)
              expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "failed" }])
            }

            expect(await refund(order, 500)).toEqual({
              status: 400,
              said: "The ₹500 refund that hadn't gone through went after all, and the order shows it. Nothing was sent now. Reload the order. The store asks for a refund reason before it sends another ₹500.",
            })
            expect(givenBack(order)).toEqual([500])
            expect(await books(order)).toEqual(books500)
            await eventsHaveRun()
            expect(await creditNotes(order)).toEqual([500])
            // Another is another, once the operator has said so.
            expect(await refund(order, 500)).toEqual(askedAbout500)
            expect(givenBack(order)).toEqual([500])
            expect(await refundOnPurpose(order, 500)).toEqual({ status: 200, said: "" })
            expect(givenBack(order)).toEqual([500, 500])
          }
        })

        it("leaves the order's sums right when the answer to any one of its writes was lost", async () => {
          const orders = container.resolve(Modules.ORDER)
          /** The write is made, and its answer lost. Medusa takes the refund off the order again. */
          const lost = (write: "addOrderTransactions" | "confirmOrderChange") => {
            const real = (orders[write] as (...args: unknown[]) => Promise<unknown>).bind(orders)
            jest.spyOn(orders, write).mockImplementationOnce((async (...args: unknown[]) => {
              await real(...args)
              throw new Error("Connection terminated unexpectedly")
            }) as never)
          }
          for (const write of ["addOrderTransactions", "confirmOrderChange"] as const) {
            const [pressed, found] = [await paidOrder(), await paidOrder()]
            lost(write)
            expect(await refund(pressed, 500)).toEqual({ status: 200, said: "" })

            unheard(found)
            await refund(found, 500)
            heardAgain(found)
            lost(write)
            expect((await refund(found, 500)).status).toBe(500)
            expect((await refund(found, 500)).said).toMatch(/went after all/)

            for (const order of [pressed, found]) {
              expect(givenBack(order)).toEqual([500])
              expect(await books(order)).toEqual(books500)
              const path = `/admin/orders/${order.id}?fields=total,summary.*,credit_lines.amount`
              const { data } = await api.get(path, admin)
              expect(data.order.total).toBe(1098)
              expect(data.order.summary.pending_difference).toBe(0)
              expect(
                data.order.credit_lines.map(({ amount }: { amount: number }) => amount)
              ).toEqual([500])
              expect(await refund(order, 100)).toEqual({ status: 200, said: "" })
            }
          }
        })

        it("is told to the next press when the browser had gone before the answer came", async () => {
          const order = await paidOrder()
          const payments = container.resolve(Modules.PAYMENT)
          const refunded = payments.refundPayment.bind(payments)
          jest.spyOn(payments, "refundPayment").mockImplementationOnce(async (asked) => {
            await sleep(700)
            return refunded(asked)
          })
          const tab = new AbortController()
          const path = `/admin/payments/${order.payment}/refund`
          const closed = api.post(path, { amount: 500 }, { ...admin, signal: tab.signal })
          await sleep(300)
          tab.abort()
          await expect(closed).rejects.toThrow()
          await sleep(1_500)

          expect((await refund(order, 500)).said).toMatch(/^The ₹500 refund .* went after all/)
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await refund(order, 500)).toEqual(askedAbout500)
          expect(givenBack(order)).toEqual([500])
          expect(await refundOnPurpose(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 500])
        })

        it("made in the dashboard stays open in the same way", async () => {
          const order = await paidOrder()
          await refund(order, 100)
          await eventsHaveRun()
          razorpay.made(order.razorpay_payment, 50_000)
          razorpay.outage(order.razorpay_order, "down", 1)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "failed" }])
          expect(await books(order)).toMatchObject({ refunds: ["succeeded 100", "pending 500"] })
          heardAgain(order)
          later(HOUR)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(await books(order)).toMatchObject({
            ...{ transactions: [-100, -500], refunds: ["succeeded 100", "succeeded 500"] },
          })
          expect(givenBack(order)).toEqual([100, 500])
        })

        it("isn't there when the database failed just after Razorpay took it: the order lists it, and the job records it", async () => {
          const order = await paidOrder()
          await invoiced(order)
          // Medusa writes what Razorpay answered on the payment, and takes this for a refusal.
          const payments = container.resolve(Modules.PAYMENT) as unknown as {
            paymentService_: { update: () => Promise<unknown> }
          }
          jest
            .spyOn(payments.paymentService_, "update")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "Something stopped this refund halfway, so nobody knows yet whether the ₹500 went. The order lists it meanwhile. The store finds out by itself, usually within 15 minutes, and Sentry tells you if it didn't go. Pressing Refund again for the same amount is safe, but don't make it in Razorpay's dashboard as well.",
          })
          expect(await books(order)).toMatchObject({ transactions: [], refunds: ["pending 500"] })
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await creditNotes(order)).toEqual([500])
        })

        it("isn't in question when Razorpay turns it away for too many requests: it goes 2 seconds later, or the operator reads that nothing went", async () => {
          const order = await paidOrder()
          razorpay.busy("/refund", 1)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500])
          razorpay.busy("/refund", 2)
          expect(await refund(order, 300)).toEqual({
            status: 400,
            said: "Razorpay can't be reached, so nothing was sent now. Try again in a few minutes.",
          })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("of everything paid is recorded by the next press too, which sends nothing", async () => {
          const order = await paidOrder()
          await invoiced(order)
          unheard(order)
          expect((await refund(order, 1598)).status).toBe(400)
          heardAgain(order)
          expect(await refund(order, 1598)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toMatchObject({
            ...{ outstanding: 0, transactions: [-1598] },
            refunds: ["succeeded 1598"],
          })
          expect(await creditNotes(order)).toEqual([1598])
        })

        it("is answered for by the same amount from Razorpay's dashboard, so nobody is told to press again for what went", async () => {
          const inItsPlace = {
            label: "refund_failed",
            value:
              "The ₹500 refund made in Razorpay's dashboard is taken for the one of ₹500 pressed in Admin before it, which never reached Razorpay. Nothing is left to do, unless you meant both: then press Refund for the other ₹500",
          }
          // The operator presses again to have the dashboard's written down.
          const order = await paidOrder()
          await neverArrived(order, 500)
          razorpay.made(order.razorpay_payment, 50_000)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(await sentry.reported(order.id, "order_id")).toEqual([inItsPlace])
          expect(await books(order)).toEqual(books500)
          expect(givenBack(order)).toEqual([500])

          // The job finds it first.
          offset = 0
          const second = await paidOrder()
          await neverArrived(second, 500)
          razorpay.made(second.razorpay_payment, 50_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${second.id}`, outcome: "done" }])
          expect(await sentry.reported(second.id, "order_id")).toEqual([inItsPlace])
          expect(await refund(second, 500)).toEqual({
            status: 400,
            said: "Nothing was sent now. Razorpay already held a refund of ₹500 that the store didn't know of, and the order shows it now. The store asks for a refund reason before it sends another ₹500.",
          })
          expect(await books(second)).toEqual(books500)
          expect(givenBack(second)).toEqual([500])
        })

        it("may be answered for by any other amount from the dashboard: the operator is told of that before pressing again", async () => {
          const order = await paidOrder()
          await neverArrived(order, 500)
          razorpay.made(order.razorpay_payment, 70_000)
          later(11 * MINUTE)
          await job()
          expect(await sentry.reported(order.id, "order_id")).toEqual([
            {
              label: "refund_failed",
              value:
                "The ₹500 refund pressed in Admin never reached Razorpay. ₹700 went back from its dashboard since then, which may have been for it too. Press Refund for the ₹500 only if it is still to go as well",
            },
          ])
          expect(givenBack(order)).toEqual([700])
        })

        it("gives way to what went back from the dashboard when the payment has no room for both, and the rest can still go", async () => {
          for (const looks of ["a press", "the job", "Cancel order"] as const) {
            offset = 0
            const order = await paidOrder()
            await neverArrived(order, 900)
            razorpay.made(order.razorpay_payment, 90_000)
            if (looks === "a press") {
              expect(await refund(order, 900)).toEqual({ status: 200, said: "" })
            }
            if (looks === "the job") {
              later(11 * MINUTE)
              expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
            }
            if (looks !== "Cancel order") {
              expect(await books(order)).toMatchObject({
                ...{ outstanding: 0, transactions: [-900], refunds: ["succeeded 900"] },
              })
              const [told, ...more] = await sentry.reported(order.id, "order_id")
              expect(told!.value).toMatch(
                /^The ₹900 refund made in Razorpay's dashboard is taken for/
              )
              expect(more).toEqual([])
            }
            expect(await cancel(order)).toEqual({ status: 200, said: "" })
            expect(givenBack(order)).toEqual([900, 698])
            expect(await books(order)).toMatchObject({
              ...{ status: "canceled", outstanding: 0 },
              refunds: ["succeeded 900", "succeeded 698"],
            })
          }
        })

        it("is one that Razorpay has when it calls the receipt a duplicate, though its list has none: nobody reads that nothing was sent, and it goes once", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "unlisted")
          for (let presses = 0; presses < 3; presses += 1) {
            expect(await refund(order, 500)).toEqual({ status: 400, said: nobodyKnows })
            expect((await books(order)).refunds).toEqual(["pending 500"])
          }
          heardAgain(order)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("goes once though the job has given it up, since the next press asks for it under the same receipt", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "unlisted")
          await refund(order, 500)
          later(11 * MINUTE)
          await job()
          expect((await sentry.reported(order.id, "order_id"))[0]!.value).toMatch(/never reached/)
          const more = { note: "The border had come undone" }
          expect(await refund(order, 500, more)).toEqual({ status: 400, said: nobodyKnows })
          expect(givenBack(order)).toEqual([500])

          heardAgain(order)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "refund",
            fields: ["note"],
            filters: { payment_id: order.payment },
          })
          expect(data).toEqual([expect.objectContaining(more)])
        })

        it("stays open when Razorpay refuses the second press: that says nothing of the first", async () => {
          const order = await paidOrder()
          await neverArrived(order, 500)
          razorpay.refundMode(order.razorpay_order, "refused")
          expect((await refund(order, 500)).said).toMatch(
            /^Razorpay refused .* capture new payments\. Nothing was sent now\. An earlier press for the same amount had no answer, so nobody knows yet whether the ₹500 went\./
          )
          expect((await books(order)).refunds).toEqual(["pending 500"])
          later(11 * MINUTE)
          await job()
          expect((await books(order)).refunds).toEqual([])
          expect(await sentry.reported(order.id, "order_id")).toHaveLength(1)
        })

        it("can still land for 10 minutes after the last press for it, however long ago the first was", async () => {
          const order = await paidOrder()
          await neverArrived(order, 500)
          await dbConnection.raw(
            "update refund set created_at = now() - interval '9 minutes' where payment_id = ?",
            [order.payment]
          )
          await neverArrived(order, 500)
          later(2 * MINUTE)
          expect(await job()).toEqual([])
          expect((await refund(order, 300)).said).toMatch(/^Nobody knows yet/)
          expect((await books(order)).refunds).toEqual(["pending 500"])
          later(9 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect((await books(order)).refunds).toEqual([])
        })

        it("says why when Razorpay refuses, keeps nothing of it, and goes once it is put right", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "refused")

          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "Razorpay refused the request (refund): Your account does not have enough balance to carry out the refund operation. You can add funds to your account from your Razorpay dashboard or capture new payments. Nothing was sent.",
          })
          expect(await books(order)).toMatchObject({ transactions: [], refunds: [] })

          razorpay.refundMode(order.razorpay_order, "processed")
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })
      })

      describe("two refunds of one order", () => {
        it("both go when the operator makes one after the other, each with its credit note and its email", async () => {
          const order = await paidOrder()
          await invoiced(order)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()

          expect(givenBack(order)).toEqual([500, 500])
          expect(await books(order)).toEqual({
            status: "pending",
            outstanding: 0,
            transactions: [-500, -500],
            refunds: ["succeeded 500", "succeeded 500"],
          })
          expect(await creditNotes(order)).toEqual([500, 500])
          expect(await emails(order)).toHaveLength(2)
        })

        it("are one when they are pressed in the same second: the second press reads why", async () => {
          const order = await paidOrder()
          const presses = await Promise.all([refund(order, 500), refund(order, 500)])

          expect(presses.map(({ status }) => status).sort()).toEqual([200, 400])
          expect(presses.find(({ status }) => status === 400)!.said).toBe(
            "Another refund or cancellation of this order, or a shipment of it, was under way, so nothing was done now. Reload the order, and press again if it's still needed."
          )
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("in cash are one when they name the same transfer and amount: the second press reads so, and two transfers are two", async () => {
          const [utr, other] = ["AXIS123456789012", "AXIS987654321098"]
          const order = await cashOrder()
          await invoiced(order)
          expect(await refund(order, 500, { note: utr })).toEqual({ status: 200, said: "" })
          for (const note of [utr, ` ${utr.toLowerCase()} `]) {
            expect(await refund(order, 500, { note })).toEqual({
              status: 400,
              said: "The ₹500 you sent with the UTR AXIS123456789012 is on this order already, so nothing was written down now. Another transfer has a UTR of its own.",
            })
          }
          await eventsHaveRun()
          expect(await books(order)).toEqual(books500)
          expect(await creditNotes(order)).toEqual([500])
          expect(await emails(order)).toEqual(["We've sent your ₹500 refund for order AK-1"])

          expect(await refund(order, 500, { note: other })).toEqual({ status: 200, said: "" })
          expect(await books(order)).toMatchObject({ transactions: [-500, -500] })
        })

        it("in cash of which the first was typed wrong come to what the transfer was, and no press writes more of it down", async () => {
          const { data } = await api.get("/admin/refund-reasons", admin)
          const refund_reason_id = data.refund_reasons[0].id
          const [utr, other] = ["AXIS123456789012", "AXIS987654321098"]
          const order = await cashOrder()
          await invoiced(order)
          expect(await refund(order, 149, { note: utr })).toEqual({ status: 200, said: "" })
          const missing = {
            status: 400,
            said: "₹149 with the UTR AXIS123456789012 is on this order already, so nothing was written down now. Another transfer has a UTR of its own. If this one came to ₹1,499 in all, choose a refund reason and press Refund for the missing ₹1,350 alone.",
          }
          expect(await refund(order, 1499, { note: utr })).toEqual(missing)
          expect(await refund(order, 1499, { note: utr, refund_reason_id })).toEqual(missing)
          // The amount that the words named, without the reason that they asked for.
          expect(await refund(order, 1350, { note: utr })).toEqual(missing)
          expect(await books(order)).toMatchObject({ transactions: [-149] })
          expect(await refund(order, 1350, { note: utr, refund_reason_id })).toEqual({
            ...{ status: 200, said: "" },
          })
          expect((await refund(order, 1499, { note: utr })).said).toMatch(
            /^The ₹1,499 you sent with the UTR AXIS123456789012 is on this order already/
          )
          await eventsHaveRun()
          expect(await books(order)).toMatchObject({ transactions: [-149, -1350] })
          expect(await creditNotes(order)).toEqual([149, 1350])

          // Less than what is there can only be a part beside it.
          const parts = await cashOrder()
          await refund(parts, 500, { note: other })
          expect((await refund(parts, 300, { note: other })).said).toMatch(
            /If this one came to ₹800 in all, choose a refund reason and press Refund for the missing ₹300 alone\.$/
          )
          const again = { note: other, refund_reason_id }
          expect(await refund(parts, 300, again)).toEqual({ status: 200, said: "" })
          expect(await books(parts)).toMatchObject({ transactions: [-500, -300] })
        })

        it("are one when the second press began before the first had its answer, however late, also when the first only read what had gone", async () => {
          const busy = expect.stringMatching(/^Another refund or cancellation/)
          const slow = await paidOrder()
          const orders = container.resolve(Modules.ORDER)
          const added = orders.addOrderTransactions.bind(orders) as (rows: unknown) => unknown
          jest.spyOn(orders, "addOrderTransactions").mockImplementationOnce((async (
            rows: unknown
          ) => {
            // Razorpay has answered by now, and Medusa's row says so.
            await sleep(900)
            return added(rows)
          }) as never)
          const first = refund(slow, 500)
          await sleep(700)
          expect(await refund(slow, 500)).toEqual({ status: 400, said: busy })
          expect(await first).toEqual({ status: 200, said: "" })
          expect(givenBack(slow)).toEqual([500])

          const found = await paidOrder()
          razorpay.refundMode(found.razorpay_order, "unheard")
          razorpay.outage(found.razorpay_order, "down", 2)
          await refund(found, 500)
          razorpay.refundMode(found.razorpay_order, "processed")
          razorpay.outage(found.razorpay_order, "up")
          later(11 * MINUTE)
          await job()
          const both = await Promise.all([refund(found, 500), refund(found, 500)])
          expect(both.map(({ said }) => said).sort()).toEqual([
            busy,
            expect.stringMatching(/went after all/),
          ])
          expect(givenBack(found)).toEqual([500])
        })

        it("and a cancellation in the same second give back everything once, and the order is cancelled", async () => {
          const order = await paidOrder()
          await invoiced(order)
          const [pressed, cancelled] = await Promise.all([refund(order, 500), cancel(order)])
          await eventsHaveRun()

          expect(cancelled).toEqual({ status: 200, said: "" })
          const given = givenBack(order)
          expect(given.reduce((sum, amount) => sum + amount, 0)).toBe(1598)
          // Whichever got the order first: a refund of a cancelled order isn't sent.
          expect(given).toEqual(pressed.status === 200 ? [500, 1098] : [1598])
          expect(await books(order)).toMatchObject({
            status: "canceled",
            outstanding: 0,
            transactions: given.map((amount) => -amount),
            refunds: given.map((amount) => `succeeded ${amount}`),
          })
        })

        it("are written with their own amounts, though the database failed just after the first one went", async () => {
          const order = await paidOrder()
          await invoiced(order)
          const write = jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "The ₹500 went, but the store couldn't write it on the order. It tries again by itself. Don't press Refund again.",
          })
          write.mockRestore()
          expect(givenBack(order)).toEqual([500])

          expect(await refund(order, 100)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(await books(order)).toEqual({
            status: "pending",
            outstanding: 0,
            transactions: [-500, -100],
            refunds: ["succeeded 500", "succeeded 100"],
          })
          expect(await creditNotes(order)).toEqual([500, 100])
          expect(await emails(order)).toHaveLength(2)
        })

        it("never go while the order has an edit open, which Medusa can't write a refund beside", async () => {
          const order = await paidOrder()
          await api.post("/admin/order-edits", { order_id: order.id }, admin)
          const said =
            "This order has an edit, a return or a claim that isn't finished. Confirm it or cancel it first. Nothing was sent."
          expect(await refund(order, 500)).toEqual({ status: 400, said })
          expect(await cancel(order)).toEqual({ status: 400, said })
          expect(givenBack(order)).toEqual([])
          expect(await books(order)).toMatchObject({
            status: "pending",
            transactions: [],
            refunds: [],
          })

          // Nor can one from the dashboard be written down, which a press finds first.
          razorpay.made(order.razorpay_payment, 20_000)
          expect(await refund(order, 500)).toEqual({ status: 400, said })

          await api.delete(`/admin/order-edits/${order.id}`, admin)
          expect((await refund(order, 500)).said).toMatch(/already held a refund of ₹200/)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([200, 500])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-200, -500] })
        })
      })

      describe("an edit that another tab opens while the money goes back", () => {
        /** Opens an edit of the order the moment Medusa has a refund of it in hand. */
        function editMeanwhile({ id }: Placed) {
          const payments = container.resolve(Modules.PAYMENT)
          const refunded = payments.refundPayment.bind(payments)
          let opened: ReturnType<typeof press> | undefined
          jest.spyOn(payments, "refundPayment").mockImplementationOnce(async (asked) => {
            opened = press("/admin/order-edits", { order_id: id })
            await sleep(700)
            return refunded(asked)
          })
          return () => opened!
        }

        it("waits for the cancellation, and then finds the order cancelled", async () => {
          const order = await paidOrder()
          const edit = editMeanwhile(order)
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          expect((await edit()).status).toBe(400)
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toEqual({
            ...{ status: "canceled", outstanding: 0, transactions: [-1598] },
            refunds: ["succeeded 1598"],
          })
        })

        it("waits for the refund, and then opens", async () => {
          const order = await paidOrder()
          const edit = editMeanwhile(order)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(await edit()).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("opens nothing, and leaves the order's refunds free, when its tab was closed while it waited or as soon as it was pressed", async () => {
          const order = await paidOrder()
          for (const open of [300, 3]) {
            const release = await holdLock(container, `order-refunds:${order.id}`)
            const tab = new AbortController()
            const closed = api
              .post("/admin/order-edits", { order_id: order.id }, { ...admin, signal: tab.signal })
              .catch(() => "closed")
            await sleep(open)
            tab.abort()
            expect(await closed).toBe("closed")
            await sleep(300)
            await release()
            await sleep(500)
            expect(await refund(order, 100)).toEqual({ status: 200, said: "" })
          }
          expect(givenBack(order)).toEqual([100, 100])
        })

        it("reads why when the refund takes longer than it waits", async () => {
          const order = await paidOrder()
          const release = await holdLock(container, `order-refunds:${order.id}`)
          expect(await press("/admin/order-edits", { order_id: order.id })).toEqual({
            status: 400,
            said: "A refund, a cancellation or a shipment of this order is under way, so nothing was opened. Reload the order, and try again if it still stands.",
          })
          await release()
        })
      })

      describe("a cancelled order whose refund Razorpay didn't take", () => {
        const STARTED =
          "We've started a refund of everything you paid, ₹1,598, back to the account you paid from."
        const OWED =
          "You paid ₹1,598, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has."
        /** An order paid online, cancelled in Admin while Razorpay does this with its refund. */
        async function cancelledWhile(mode: "refused" | "away" | "unheard") {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, mode)
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          return order
        }
        /** The receipts that Razorpay was asked for a refund under. */
        const receipts = () =>
          razorpay.asked.flatMap(({ call, body }) =>
            call.endsWith("/refund") ? [String(body.receipt)] : []
          )
        const lowBalance = {
          label: "refund_failed",
          value: expect.stringContaining("Your account does not have enough balance"),
        }

        it("tells the shopper that it hasn't started, tries it again each hour under one receipt, tells the operator each time, and tells the shopper once it has", async () => {
          const order = await cancelledWhile("refused")
          expect(await page(order)).toEqual({ started: [], owed: 1598 })
          expect(await cancelledEmail(order)).toContain(OWED)
          expect(await books(order)).toMatchObject({ status: "canceled", transactions: [] })
          expect(await job()).toEqual([])

          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "failed" }])
          expect(await sentry.reported(order.id, "order_id")).toEqual([lowBalance])
          later(30 * MINUTE)
          expect(await job()).toEqual([])
          later(30 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "failed" }])
          expect(await sentry.reported(order.id, "order_id")).toEqual([lowBalance, lowBalance])
          const [first] = receipts()
          expect(receipts()).toEqual([first, first, first])

          razorpay.refundMode(order.razorpay_order, "processed")
          later(HOUR)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toEqual({
            status: "canceled",
            outstanding: 0,
            transactions: [-1598],
            refunds: ["succeeded 1598"],
          })
          expect(await page(order)).toEqual({ started: [1598], owed: 0 })
          expect(await emails(order)).toEqual([
            "We've cancelled your order AK-1",
            "We've started your ₹1,598 refund for order AK-1",
          ])

          // Its later looks find it processed, and send nothing more to anyone.
          for (let hours = 0; hours < 4; hours += 1) {
            later(HOUR)
            expect(await job()).toEqual([])
          }
          expect(givenBack(order)).toEqual([1598])
          expect(await emails(order)).toHaveLength(2)
        })

        it("isn't there when only the answer was lost: Razorpay's list has the refund, and the order says so at once", async () => {
          const order = await cancelledWhile("unheard")
          expect(givenBack(order)).toEqual([1598])
          expect(await page(order)).toEqual({ started: [1598], owed: 0 })
          expect(await cancelledEmail(order)).toContain(STARTED)
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
          later(HOUR)
          expect(await job()).toEqual([])
          expect(givenBack(order)).toEqual([1598])
        })

        it("finds the refund that went while neither the answer nor the list reached the store, and sends no second one", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "unheard")
          // Read once by the press and once before the refund.
          razorpay.outage(order.razorpay_order, "down", 2)
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await page(order)).toEqual({ started: [], owed: 1598 })
          expect(await cancelledEmail(order)).toContain(OWED)

          razorpay.refundMode(order.razorpay_order, "processed")
          razorpay.outage(order.razorpay_order, "up")
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
          expect(await page(order)).toEqual({ started: [1598], owed: 0 })
          expect(await emails(order)).toHaveLength(2)
          expect(await sentry.reported(order.id, "order_id")).toEqual([])
        })

        it("goes at once when the operator refunds what is left in Admin, and no other amount goes", async () => {
          const order = await cancelledWhile("refused")
          razorpay.refundMode(order.razorpay_order, "processed")
          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "This order is cancelled, so everything left of it goes back, and the store sends that by itself. To send it now, refund ₹1,598.",
          })
          expect(givenBack(order)).toEqual([])
          expect(await refund(order, 1598)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
          expect(await emails(order)).toHaveLength(2)
          expect(await refund(order, 1598)).toEqual({
            status: 400,
            said: "This order is cancelled, and everything paid for it has gone back. Nothing was sent.",
          })
          later(HOUR)
          expect(await job()).toEqual([])
          expect(givenBack(order)).toEqual([1598])
        })

        it("is written down, and not sent again, when the operator made it in Razorpay's dashboard", async () => {
          const order = await cancelledWhile("refused")
          razorpay.refundMode(order.razorpay_order, "processed")
          razorpay.made(order.razorpay_payment, 159_800)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toMatchObject({
            ...{ outstanding: 0, transactions: [-1598] },
            refunds: ["succeeded 1598"],
          })
          expect(await emails(order)).toHaveLength(2)
        })

        it("in cash is the operator's to send by UPI: the shopper reads so, and Refund with the UTR writes it down", async () => {
          const order = await cashOrder()
          const { id } = order
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(await page(order)).toEqual({ started: [], owed: 1598 })
          expect(await cancelledEmail(order)).toContain(
            "You paid ₹1,598, and all of it goes back to you by UPI. The refund hasn't started yet"
          )

          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${id}`, outcome: "failed" }])
          expect(await sentry.reported(id, "order_id")).toEqual([
            {
              label: "refund_failed",
              value:
                "The order is cancelled, and its ₹1,598 of cash is still with the store. Send it by UPI if you haven't yet, then press Refund in Admin with the UTR as the note",
            },
          ])

          expect((await refund(order, 1598)).said).toContain("write only the transfer's UTR")
          const note = "AXIS123456789012"
          expect(await refund(order, 1598, { note })).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(await books(order)).toMatchObject({
            ...{ outstanding: 0, transactions: [-1598] },
            refunds: ["succeeded 1598"],
          })
          expect(await page(order)).toEqual({ started: [1598], owed: 0 })
          expect(await emails(order)).toEqual([
            "We've cancelled your order AK-1",
            "We've sent your ₹1,598 refund for order AK-1",
          ])
          later(HOUR)
          expect(await job()).toEqual([])
        })

        it("leaves the rest of one refunded in part: what went and what is owed add up to what was paid", async () => {
          const order = await paidOrder()
          await refund(order, 500)
          razorpay.refundMode(order.razorpay_order, "refused")
          await cancel(order)
          await eventsHaveRun()
          expect(await page(order)).toEqual({ started: [500], owed: 1098 })
          expect(await cancelledEmail(order)).toContain(
            "We sent back ₹500 earlier. The refund of the other ₹1,098 hasn't started yet. It goes to the account you paid from."
          )
          razorpay.refundMode(order.razorpay_order, "processed")
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(givenBack(order)).toEqual([500, 1098])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-500, -1098] })
        })
      })

      describe("a cancelled order of which some had gone back before", () => {
        /** What the order's page gets of it, in rupees. */
        async function told({ id, who }: Placed) {
          const headers = { ...storefront, ...who }
          const { data } = await api.get(`/store/customers/me/orders/${id}`, { headers })
          const { refund_earlier_paise: earlier, refund_owed_paise: owed = 0 } = data
          return { earlier: earlier === undefined ? null : earlier / 100, owed: owed / 100 }
        }
        /** All that the shopper's inbox shows of the cancelled email: its subject, its preview line, both parts. */
        async function shown({ email }: Placed) {
          const [sent] = (await inbox(email)).filter(({ subject }) => subject.includes("cancelled"))
          return `${sent!.subject} ${sent!.html} ${sent!.text}`.replace(/\s+/g, " ")
        }

        it("tells its shopper what went earlier and what goes now, and never that all of it is on its way", async () => {
          const order = await paidOrder()
          expect(await refund(order, 250)).toEqual({ status: 200, said: "" })
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()

          expect(givenBack(order)).toEqual([250, 1348])
          const email = await shown(order)
          expect(email).toContain(
            "Nothing will be sent. We sent back ₹250 earlier, and the other ₹1,348 goes back to the account you paid from."
          )
          expect(await cancelledEmail(order)).toContain(
            "We've cancelled order AK-1, so nothing will be sent. We sent back ₹250 earlier. We've started a refund of the other ₹1,348, back to the account you paid from. It should reach you within 5 to 7 working days."
          )
          expect(email).not.toMatch(/1,598|everything you paid/)
          expect(await told(order)).toEqual({ earlier: 250, owed: 0 })
          expect(await emails(order)).toEqual([
            "We've started your ₹250 refund for order AK-1",
            "We've cancelled your order AK-1",
          ])
        })

        it("says that the rest hasn't started while Razorpay refuses it, and that it has once it has", async () => {
          const order = await paidOrder()
          await refund(order, 250)
          razorpay.refundMode(order.razorpay_order, "refused")
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(await cancelledEmail(order)).toContain(
            "We sent back ₹250 earlier. The refund of the other ₹1,348 hasn't started yet. It goes to the account you paid from. We'll email you as soon as it has started."
          )
          expect(await shown(order)).not.toMatch(/1,598|everything you paid/)
          expect(await told(order)).toEqual({ earlier: 250, owed: 1348 })

          razorpay.refundMode(order.razorpay_order, "processed")
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(await told(order)).toEqual({ earlier: 250, owed: 0 })
          expect(await page(order)).toEqual({ started: [250, 1348], owed: 0 })
          expect((await emails(order)).at(-1)).toBe(
            "We've started your ₹1,348 refund for order AK-1"
          )
        })

        it("counts a refund that the operator had made in Razorpay's dashboard, and that nobody had written down before the press", async () => {
          const [part, all] = [await paidOrder(), await paidOrder()]
          razorpay.made(part.razorpay_payment, 25_000)
          razorpay.made(all.razorpay_payment, 159_800)
          for (const order of [part, all]) {
            expect(await cancel(order)).toEqual({ status: 200, said: "" })
          }
          await eventsHaveRun()
          expect(await cancelledEmail(part)).toContain(
            "We sent back ₹250 earlier. We've started a refund of the other ₹1,348, back to the account you paid from."
          )
          expect(await told(part)).toEqual({ earlier: 250, owed: 0 })
          expect(givenBack(all)).toEqual([1598])
          const email = await shown(all)
          expect(email).toContain(
            "Nothing will be sent. We sent back everything you paid, ₹1,598, earlier."
          )
          expect(email).not.toMatch(/goes back|started/)
          expect(await told(all)).toEqual({ earlier: 1598, owed: 0 })
        })

        it("never says that the shopper has one that their bank had failed before the cancellation, whoever knew of it, and still names what did go", async () => {
          const lastFails = ({ razorpay_order }: Placed) => {
            razorpay.refundsOf(razorpay_order).at(-1)!.status = "failed"
          }
          const [unknown, known, beside] = [await paidOrder(), await paidOrder(), await paidOrder()]
          await refund(beside, 100)
          for (const order of [unknown, known, beside]) await refund(order, 250)
          lastFails(known)
          later(11 * MINUTE)
          await job()
          for (const order of [unknown, beside]) lastFails(order)
          for (const order of [unknown, known, beside]) {
            expect(await cancel(order)).toEqual({ status: 200, said: "" })
          }
          await eventsHaveRun()

          for (const order of [unknown, known]) {
            expect(givenBack(order)).toEqual([1348])
            expect(await told(order)).toEqual({ earlier: null, owed: 0 })
            expect(await cancelledEmail(order)).toContain(
              "We've started a refund of everything you paid, ₹1,598, back to the account you paid from."
            )
            expect(await shown(order)).not.toMatch(/earlier/)
          }
          expect(givenBack(beside)).toEqual([100, 1248])
          expect(await told(beside)).toEqual({ earlier: 100, owed: 0 })
          expect(await cancelledEmail(beside)).toContain(
            "We sent back ₹100 earlier. We've started a refund of the other ₹1,498, back to the account you paid from."
          )
        })

        it("forgets what a press that Medusa refused had written, once the bank has failed that refund", async () => {
          const order = await paidOrder()
          await refund(order, 250)
          expect((await shipOrder(api, admin.headers, order.id)).status).toBe(200)
          expect((await cancel(order)).status).toBe(400)
          const [parcel] = await container
            .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
            .listShipments({ order_id: order.id })
          const unpack = `/admin/orders/${order.id}/fulfillments/${parcel!.fulfillment_id}/cancel`
          expect((await press(unpack, {})).status).toBe(200)
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(await told(order)).toEqual({ earlier: null, owed: 0 })
          expect(await shown(order)).not.toMatch(/earlier/)
        })

        it("takes none of the cancellation's own refund for an earlier one, when it stopped once that had gone and the job finished it", async () => {
          const order = await paidOrder()
          await refund(order, 250)
          jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect((await cancel(order)).status).toBe(500)
          expect(givenBack(order)).toEqual([250, 1348])
          expect(await job()).toEqual([{ key: `cancel:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(await told(order)).toEqual({ earlier: 250, owed: 0 })
          expect(await cancelledEmail(order)).toContain(
            "We sent back ₹250 earlier. We've started a refund of the other ₹1,348, back to the account you paid from."
          )
        })

        it("tells a shopper who paid in cash what went by UPI earlier, and what still comes that way", async () => {
          const order = await cashOrder()
          const note = "AXIS123456789012"
          expect(await refund(order, 250, { note })).toEqual({ status: 200, said: "" })
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(await cancelledEmail(order)).toContain(
            "We sent back ₹250 earlier. The refund of the other ₹1,348 hasn't started yet. It goes to you by UPI."
          )
          expect(await told(order)).toEqual({ earlier: 250, owed: 1348 })
        })

        it("isn't told apart on one with no earlier refund, nor on one that was cancelled before the store kept it, whose email still goes in the words of then", async () => {
          const STARTED =
            /We've started a refund of everything you paid, ₹1,598, back to the account/
          const [none, old] = [await paidOrder(), await paidOrder()]
          expect(await cancel(none)).toEqual({ status: 200, said: "" })
          await refund(old, 250)
          // As the store cancelled it then: with nothing written on the order first.
          await cancelOrderWorkflow(container).run({ input: { order_id: old.id } })
          await eventsHaveRun()
          for (const order of [none, old]) {
            expect(await cancelledEmail(order)).toMatch(STARTED)
            expect(await told(order)).toEqual({ earlier: null, owed: 0 })
          }
        })
      })

      describe("a refund that Razorpay takes and fails later", () => {
        const sentFailed = {
          status: 400,
          said: "Razorpay had failed the ₹500 refund that the order shows already, so this press sent that one again, and no other. The store asks for a refund reason before it sends another ₹500.",
        }

        /** What the operator is told of one that waits for their press. */
        const waits = (left: string) => ({
          label: "refund_failed",
          value: `Razorpay took a refund and failed it afterwards, so ${left} is still to go to the shopper. The store doesn't send it by itself: press Send it again under Order operations on the order's page`,
        })
        /** What Send it again answers while the operator may not have read of money that went back. */
        const readFirst = (went: string, left: string) => ({
          status: 400,
          said: `Nothing was sent now. ${went} of this payment went back already, and you may not have read so yet: the order shows it. Reload the order. Press Send it again once more if the ${left} is still to go.`,
        })
        /** And once it has gone. */
        const goneAlready = {
          status: 400,
          said: "The ₹500 refund that hadn't gone through went after all, and the order shows it. Nothing was sent now.",
        }
        const told = (order: Placed) => sentry.reported(order.id, "order_id")
        const reported = ({ id }: Placed) => [{ key: `refunds:${id}`, outcome: "reported" }]
        /** What Order operations shows of the order. */
        const panel = async ({ id }: Placed) =>
          (await api.get(`/admin/orders/${id}/shipments`, admin)).data
        /** The refunds that it offers to send again, in rupees, each with its id. */
        async function offered(order: Placed) {
          return ((await panel(order)).failed_refunds ?? []).map(
            (one: { id: string; amount_paise: number }) => [one.id, one.amount_paise / 100] as const
          ) as (readonly [string, number])[]
        }
        /** The one refund that it offers to send again. */
        async function idOfOffered(order: Placed) {
          const [refund, ...more] = await offered(order)
          if (!refund || more.length > 0) throw new Error("not one refund to send again")
          return refund[0]
        }
        /** Send it again, on that one. */
        const sendAgain = async (order: Placed) => pressAgain(order, await idOfOffered(order))
        async function pressAgain({ id }: Placed, refundId: string) {
          const path = `/admin/orders/${id}/refunds/${refundId}/send-again`
          const { status, data } = await api.post(
            path,
            {},
            { ...admin, validateStatus: () => true }
          )
          return status === 200 ? data : { status, said: String(data?.message ?? "") }
        }

        it("is told with its order once a day, and goes once when the operator sends it again, with nothing written on the order twice", async () => {
          const order = await paidOrder()
          await invoiced(order)
          razorpay.refundMode(order.razorpay_order, "failed")
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()

          later(11 * MINUTE)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toEqual([waits("₹500")])
          razorpay.refundMode(order.razorpay_order, "processed")
          for (let hours = 0; hours < 3; hours += 1) {
            later(HOUR)
            expect(await job()).toEqual([])
          }
          later(21 * HOUR)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toEqual([waits("₹500"), waits("₹500")])
          expect(givenBack(order)).toEqual([])

          expect((await offered(order)).map(([, amount]) => amount)).toEqual([500])
          expect(await sendAgain(order)).toEqual({ amount_paise: 50_000 })
          expect(await offered(order)).toEqual([])
          for (let days = 0; days < 3; days += 1) {
            later(25 * HOUR)
            expect(await job()).toEqual([])
          }
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await creditNotes(order)).toEqual([500])
          expect(await emails(order)).toHaveLength(1)
          expect(await told(order)).toHaveLength(2)

          // The operator knows of that one, so another of the same amount is another.
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 500])
        })

        it("is sent again by the operator's own press, once, with no second one beside it", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "failed")
          await refund(order, 500)
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          razorpay.refundMode(order.razorpay_order, "refused")
          expect((await refund(order, 500)).said).toMatch(
            /not have enough balance .* Nothing was sent\.$/
          )
          expect(await sentry.reported(order.id, "order_id")).toHaveLength(1)

          razorpay.refundMode(order.razorpay_order, "processed")
          expect(await refund(order, 500)).toEqual(sentFailed)
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          await eventsHaveRun()
          later(2 * HOUR)
          expect(await job()).toEqual([])
          expect(givenBack(order)).toEqual([500])
        })

        /** An order of which ₹500 went back, and Razorpay failed that afterwards. */
        async function bounced() {
          const order = await paidOrder()
          await refund(order, 500)
          await eventsHaveRun()
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          return order
        }
        const went = {
          status: 400,
          said: "The ₹500 refund that hadn't gone through went after all, and the order shows it. Nothing was sent now. Reload the order. The store asks for a refund reason before it sends another ₹500. The ₹500 is what Razorpay had failed before, and no new refund.",
        }
        /** The refund goes, and neither its answer nor the list that follows it reaches the store. */
        function unheard({ razorpay_order }: Placed) {
          razorpay.refundMode(razorpay_order, "unheard")
          razorpay.outage(razorpay_order, "down", 2)
        }
        const heardAgain = ({ razorpay_order }: Placed) => {
          razorpay.refundMode(razorpay_order, "processed")
          razorpay.outage(razorpay_order, "up")
        }

        it("goes once when the press that sends it again hears nothing, and the operator presses as told", async () => {
          const order = await bounced()
          unheard(order)
          expect((await refund(order, 500)).said).toMatch(
            /^Razorpay gave no clear answer.* Pressing Refund again for the same amount is safe, but /
          )
          heardAgain(order)

          expect(await refund(order, 500)).toEqual(went)
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          // Another is another, once the operator has said so.
          expect(await refund(order, 500)).toEqual(askedAbout500)
          expect(givenBack(order)).toEqual([500])
          expect(await refundOnPurpose(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 500])
        })

        it("is looked at in the job's next run, and not an hour on, when the press that sends it again hears nothing", async () => {
          const order = await paidOrder()
          await refund(order, 500)
          await eventsHaveRun()
          later(11 * MINUTE)
          expect(await job()).toEqual([])
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          razorpay.refundMode(order.razorpay_order, "away")
          expect((await refund(order, 500)).said).toMatch(/usually within 15 minutes/)
          expect(await told(order)).toEqual([waits("₹500")])
          expect(givenBack(order)).toEqual([])

          // It didn't go, so the operator is told, as the press said.
          razorpay.refundMode(order.razorpay_order, "processed")
          later(5 * MINUTE)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toEqual([waits("₹500"), waits("₹500")])
          expect(givenBack(order)).toEqual([])
          expect(await sendAgain(order)).toEqual({ amount_paise: 50_000 })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("goes once when Send it again hears nothing, and the operator then presses it once more, or Refund", async () => {
          const [again, other] = [await bounced(), await bounced()]
          for (const order of [again, other]) {
            const id = await idOfOffered(order)
            unheard(order)
            expect(await pressAgain(order, id)).toEqual({
              status: 400,
              said: "Razorpay gave no clear answer, so nobody knows yet whether the ₹500 went. The order lists it meanwhile. The store finds out by itself, usually within 15 minutes, and Sentry tells you if it didn't go. Pressing Send it again once more is safe, but don't make it in Razorpay's dashboard as well.",
            })
            heardAgain(order)
          }

          expect(await sendAgain(again)).toEqual(goneAlready)
          expect(await refund(again, 500)).toEqual(askedAbout500)
          expect(await refund(other, 500)).toEqual(went)
          later(HOUR)
          await job()
          for (const order of [again, other]) {
            expect(await offered(order)).toEqual([])
            expect(givenBack(order)).toEqual([500])
            expect(await books(order)).toEqual(books500)
          }
        })

        it("goes once when two presses in the same second send it again", async () => {
          const order = await bounced()
          const presses = await Promise.all([refund(order, 500), refund(order, 500)])
          expect(presses.map(({ said }) => said).sort()).toEqual([
            expect.stringMatching(/^Another refund or cancellation/),
            sentFailed.said,
          ])
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("is what the press for its amount sends, in words, since Admin shows nothing new of it; one that is meant beside it goes with a refund reason", async () => {
          const order = await bounced()
          expect(await refund(order, 500)).toEqual(sentFailed)
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          expect(await refund(order, 500)).toEqual(askedAbout500)
          expect(givenBack(order)).toEqual([500])
          expect(await refundOnPurpose(order, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 500])
        })

        it("goes once when the operator made it again in Razorpay's dashboard, and then presses Refund", async () => {
          const [pressed, found] = [await bounced(), await bounced()]
          for (const { razorpay_payment } of [pressed, found])
            razorpay.made(razorpay_payment, 50_000)
          // The press finds it, as it finds any that the dashboard made: it is the answer.
          expect(await refund(pressed, 500)).toEqual({ status: 200, said: "" })
          later(11 * MINUTE)
          await job()
          // The job found it first, so the press reads so.
          expect(await refund(found, 500)).toEqual(went)
          for (const order of [pressed, found]) {
            expect(givenBack(order)).toEqual([500])
            expect(await books(order)).toEqual(books500)
          }
        })

        it("goes once when the job found one from the dashboard, and the operator then presses Refund to have it written down", async () => {
          const order = await paidOrder()
          // Something of this order's refunds is still open, so the job looks at them.
          await refund(order, 100)
          await eventsHaveRun()
          razorpay.made(order.razorpay_payment, 50_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(await refund(order, 500)).toEqual({
            status: 400,
            said: "Nothing was sent now. Razorpay already held a refund of ₹500 that the store didn't know of, and the order shows it now. The store asks for a refund reason before it sends another ₹500.",
          })
          expect(givenBack(order)).toEqual([100, 500])
        })

        it("is told of before any other goes, whatever its amount, when the job found it; two that a press finds are the answer to a press for both", async () => {
          const [found, pressed] = [await paidOrder(), await paidOrder()]
          // Something of this order's refunds is still open, so the job looks at them.
          await refund(found, 100)
          await eventsHaveRun()
          for (const { razorpay_payment } of [found, pressed]) {
            for (const amount of [30_000, 20_000]) razorpay.made(razorpay_payment, amount)
          }
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${found.id}`, outcome: "done" }])
          const both = {
            status: 400,
            said: "Nothing was sent now. Razorpay already held a refund of ₹200 and one of ₹300 that the store didn't know of, and the order shows it now. The store asks for a refund reason before it sends another ₹500.",
          }
          expect(await refund(found, 500)).toEqual(both)
          expect(givenBack(found)).toEqual([100, 300, 200])
          expect(await refund(found, 50)).toEqual({ status: 200, said: "" })
          expect(givenBack(found)).toEqual([100, 300, 200, 50])

          expect(await refund(pressed, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(pressed)).toEqual([300, 200])
          expect((await books(pressed)).transactions).toEqual([-200, -300])
          expect(await refund(pressed, 500)).toEqual({ status: 200, said: "" })
          expect(givenBack(pressed)).toEqual([300, 200, 500])
        })

        it("holds back no other refund once the operator has made it again in Razorpay's dashboard", async () => {
          const order = await bounced()
          razorpay.made(order.razorpay_payment, 50_000)
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(await refund(order, 300)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 300])
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([500, 300, 798])
          expect(await books(order)).toMatchObject({
            ...{ status: "canceled", outstanding: 0 },
            transactions: [-500, -300, -798],
          })
          expect(await page(order)).toEqual({ started: [500, 300, 798], owed: 0 })
        })

        it("is left to the operator's own press once they gave back more than it in the dashboard, which may be for it too, and beside less", async () => {
          const order = await bounced()
          razorpay.made(order.razorpay_payment, 70_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(givenBack(order)).toEqual([700])
          expect(await told(order)).toEqual([
            {
              label: "refund_failed",
              value:
                "Razorpay took a refund and failed it afterwards, so ₹500 is still to go to the shopper. The store doesn't send it by itself. ₹700 went back from Razorpay's dashboard as well, which may have been for it too, so press Send it again under Order operations on the order's page only if the ₹500 is still to go",
            },
          ])
          expect((await panel(order)).failed_refunds).toEqual([
            { id: expect.any(String), amount_paise: 50_000, beside_paise: 70_000 },
          ])

          expect((await refund(order, 500)).said).toMatch(/already held a refund of ₹700/)
          expect(await refund(order, 500)).toEqual(sentFailed)
          expect(givenBack(order)).toEqual([700, 500])
          expect(await books(order)).toMatchObject({ transactions: [-500, -700] })

          offset = 0
          const less = await bounced()
          razorpay.made(less.razorpay_payment, 30_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${less.id}`, outcome: "done" }])
          expect(givenBack(less)).toEqual([300])
          expect(await sendAgain(less)).toEqual(readFirst("₹300", "₹500"))
          expect(givenBack(less)).toEqual([300])
          expect(await sendAgain(less)).toEqual({ amount_paise: 50_000 })
          expect(givenBack(less)).toEqual([300, 500])
        })

        it("holds back nothing when the operator gave it back in the dashboard with more, or in part, than fits beside it", async () => {
          const order = await bounced()
          razorpay.made(order.razorpay_payment, 120_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-500, -700] })
          expect((await refund(order, 100)).said).toMatch(/^Nothing was sent now/)
          expect(await refund(order, 100)).toEqual({ status: 200, said: "" })
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([1200, 100, 298])
          expect(await books(order)).toMatchObject({ status: "canceled", outstanding: 0 })

          offset = 0
          const part = await paidOrder()
          await refund(part, 1000)
          await eventsHaveRun()
          razorpay.refundsOf(part.razorpay_order)[0]!.status = "failed"
          razorpay.made(part.razorpay_payment, 80_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${part.id}`, outcome: "done" }])
          expect(await told(part)).toEqual([waits("₹200")])
          expect(givenBack(part)).toEqual([800])
          expect(await sendAgain(part)).toEqual(readFirst("₹800", "₹200"))
          expect(await sendAgain(part)).toEqual({ amount_paise: 20_000 })
          expect(givenBack(part)).toEqual([800, 200])
          expect(await books(part)).toMatchObject({ outstanding: 0, transactions: [-1000] })
          later(HOUR)
          expect(await job()).toEqual([])
          expect(givenBack(part)).toEqual([800, 200])
        })

        it("isn't at its end when the dashboard gave a part of it: the operator is told of the rest until that has gone too", async () => {
          const order = await paidOrder()
          await refund(order, 1598)
          await eventsHaveRun()
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          razorpay.made(order.razorpay_payment, 100_000)
          razorpay.refundMode(order.razorpay_order, "refused")
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          later(25 * HOUR)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toEqual([waits("₹598"), waits("₹598")])
          expect(await sendAgain(order)).toEqual(readFirst("₹1,000", "₹598"))
          expect((await sendAgain(order)).said).toMatch(/enough balance .* Nothing was sent\.$/)
          expect(givenBack(order)).toEqual([1000])

          razorpay.refundMode(order.razorpay_order, "processed")
          expect(await sendAgain(order)).toEqual({ amount_paise: 59_800 })
          expect(givenBack(order)).toEqual([1000, 598])
          for (let days = 0; days < 3; days += 1) {
            later(25 * HOUR)
            expect(await job()).toEqual([])
          }
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
        })

        it("is at its end with the rest, when the operator gives everything back in Razorpay's dashboard", async () => {
          const order = await bounced()
          razorpay.refundMode(order.razorpay_order, "refused")
          await cancel(order)
          await eventsHaveRun()
          expect(await page(order)).toEqual({ started: [500], owed: 1098 })
          razorpay.refundMode(order.razorpay_order, "processed")
          razorpay.made(order.razorpay_payment, 159_800)

          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toEqual({
            ...{ status: "canceled", outstanding: 0, transactions: [-500, -1098] },
            refunds: ["succeeded 500", "succeeded 1098"],
          })
          expect(await page(order)).toEqual({ started: [500, 1098], owed: 0 })
          later(HOUR)
          expect(await job()).toEqual([])
          expect(givenBack(order)).toEqual([1598])
        })

        it("of a cancelled order waits for the operator too, and goes once, with no second email", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "failed")
          await cancel(order)
          await eventsHaveRun()
          later(11 * MINUTE)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toEqual([waits("₹1,598")])
          razorpay.refundMode(order.razorpay_order, "refused")
          expect((await sendAgain(order)).said).toMatch(/enough balance .* Nothing was sent\.$/)

          razorpay.refundMode(order.razorpay_order, "processed")
          later(HOUR)
          expect(await job()).toEqual([])
          expect(givenBack(order)).toEqual([])
          expect(await sendAgain(order)).toEqual({ amount_paise: 159_800 })
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
          // The cancelled email said that it had started, and nothing says so a second time.
          later(HOUR)
          expect(await job()).toEqual([])
          await eventsHaveRun()
          expect(await emails(order)).toEqual(["We've cancelled your order AK-1"])
        })

        /** A refund that Razorpay takes and then fails, before the store has heard that it took it. */
        async function failsUnheard(order: Placed, ask: () => Promise<unknown>) {
          unheard(order)
          await ask()
          await eventsHaveRun()
          heardAgain(order)
          razorpay.refundsOf(order.razorpay_order).at(-1)!.status = "failed"
        }

        it("of a cancelled order waits for the operator also when nobody had heard that Razorpay took it, and one that never reached Razorpay goes by itself", async () => {
          const [order, never] = [await paidOrder(), await paidOrder()]
          await failsUnheard(order, () => cancel(order))
          razorpay.refundMode(never.razorpay_order, "away")
          await cancel(never)
          razorpay.refundMode(never.razorpay_order, "processed")
          expect([await page(order), await page(never)]).toEqual([
            { started: [], owed: 1598 },
            { started: [], owed: 1598 },
          ])

          later(11 * MINUTE)
          await job()
          expect([givenBack(order), givenBack(never)]).toEqual([[], [1598]])
          expect([await told(order), await told(never)]).toEqual([[waits("₹1,598")], []])
          expect((await offered(order)).map(([, amount]) => amount)).toEqual([1598])
          for (let hours = 0; hours < 3; hours += 1) {
            later(HOUR)
            expect(await job()).toEqual([])
          }
          later(21 * HOUR)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toHaveLength(2)
          expect(givenBack(order)).toEqual([])

          expect(await sendAgain(order)).toEqual({ amount_paise: 159_800 })
          later(25 * HOUR)
          expect(await job()).toEqual([])
          await eventsHaveRun()
          for (const one of [order, never]) {
            expect(givenBack(one)).toEqual([1598])
            const { data } = await api.get(`/admin/orders/${one.id}?fields=payment_status`, admin)
            expect(data.order.payment_status).toBe("refunded")
            expect(await books(one)).toEqual({
              ...{ status: "canceled", outstanding: 0, transactions: [-1598] },
              refunds: ["succeeded 1598"],
            })
            expect(await emails(one)).toHaveLength(2)
          }
        })

        it("of a cancelled order waits in the same way when it was the job, or a press of Refund, that hadn't heard of it", async () => {
          const [byJob, byPress] = [await paidOrder(), await paidOrder()]
          for (const order of [byJob, byPress]) {
            razorpay.refundMode(order.razorpay_order, "refused")
            await cancel(order)
          }
          await failsUnheard(byPress, () => refund(byPress, 1598))
          later(11 * MINUTE)
          await failsUnheard(byJob, job)
          later(HOUR)
          await job()
          for (const order of [byJob, byPress]) {
            expect((await told(order)).at(-1)).toEqual(waits("₹1,598"))
            expect(givenBack(order)).toEqual([])
            expect(await sendAgain(order)).toEqual({ amount_paise: 159_800 })
            later(HOUR)
            expect(await job()).toEqual([])
            expect(givenBack(order)).toEqual([1598])
            expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
          }
        })

        it("is on the order's books once, with one email, when nobody had heard of it, and goes at Send it again or at the press that the operator was told is safe", async () => {
          const [order, other] = [await paidOrder(), await paidOrder()]
          await invoiced(order)
          for (const one of [order, other]) await failsUnheard(one, () => refund(one, 500))
          expect(await refund(other, 500)).toEqual(sentFailed)
          later(11 * MINUTE)
          await job()
          expect(await told(order)).toEqual([waits("₹500")])
          expect([givenBack(order), givenBack(other)]).toEqual([[], [500]])

          expect(await sendAgain(order)).toEqual({ amount_paise: 50_000 })
          later(HOUR)
          expect(await job()).toEqual([])
          await eventsHaveRun()
          for (const one of [order, other]) {
            expect(givenBack(one)).toEqual([500])
            expect(await books(one)).toEqual(books500)
            expect(await emails(one)).toHaveLength(1)
          }
          expect(await creditNotes(order)).toEqual([500])
        })

        it("that nobody had heard of holds back nothing else of a cancelled order either, and what the dashboard gave of it counts", async () => {
          const [order, inPart] = [await paidOrder(), await paidOrder()]
          await failsUnheard(order, () => refund(order, 500))
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([1098])
          await failsUnheard(inPart, () => cancel(inPart))
          razorpay.made(inPart.razorpay_payment, 100_000)

          later(11 * MINUTE)
          await job()
          expect([await told(order), await told(inPart)]).toEqual([
            [waits("₹500")],
            [waits("₹598")],
          ])
          expect([givenBack(order), givenBack(inPart)]).toEqual([[1098], [1000]])
          expect(await sendAgain(order)).toEqual({ amount_paise: 50_000 })
          expect(await sendAgain(inPart)).toEqual({ amount_paise: 59_800 })
          for (const one of [order, inPart]) {
            expect(await books(one)).toMatchObject({ status: "canceled", outstanding: 0 })
            expect(await offered(one)).toEqual([])
          }
        })

        it("that nobody had heard of leaves its room to a cancelled order's whole refund, which Razorpay's list may still be about to show", async () => {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "unlisted")
          await refund(order, 500)
          later(11 * MINUTE)
          await job()
          offset = 0
          razorpay.refundMode(order.razorpay_order, "processed")
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          // Razorpay lists the failed one from here on.
          expect(await refund(order, 100)).toEqual({ status: 200, said: "" })

          razorpay.refundMode(order.razorpay_order, "unlisted")
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          expect((await refund(order, 1498)).said).toMatch(/Nothing was sent\.$/)
          razorpay.refundMode(order.razorpay_order, "processed")
          later(2 * HOUR)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(givenBack(order)).toEqual([100, 1498])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-100, -1498] })
          expect(await page(order)).toEqual({ started: [100, 1498], owed: 0 })
          expect(await offered(order)).toEqual([])
        })

        it("holds back nothing else of a cancelled order: the rest goes by itself, and it waits", async () => {
          const order = await bounced()
          razorpay.refundMode(order.razorpay_order, "refused")
          await cancel(order)
          razorpay.refundMode(order.razorpay_order, "processed")
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(givenBack(order)).toEqual([1098])
          expect(await told(order)).toEqual([waits("₹500")])

          expect(await sendAgain(order)).toEqual({ amount_paise: 50_000 })
          expect(givenBack(order)).toEqual([1098, 500])
          expect(await books(order)).toEqual({
            ...{ status: "canceled", outstanding: 0, transactions: [-500, -1098] },
            refunds: ["succeeded 500", "succeeded 1098"],
          })
        })

        it("is at its end when the operator made it again in Razorpay's dashboard: nothing is told, and a page from before sends no second one", async () => {
          const order = await bounced()
          const id = await idOfOffered(order)
          razorpay.made(order.razorpay_payment, 50_000)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(await offered(order)).toEqual([])
          expect(await pressAgain(order, id)).toEqual(goneAlready)
          later(25 * HOUR)
          expect(await job()).toEqual([])
          expect(await told(order)).toEqual([])
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("goes once when Send it again is pressed twice in the same second, also beside an edit that is open", async () => {
          const order = await bounced()
          const id = await idOfOffered(order)
          await api.post("/admin/order-edits", { order_id: order.id }, admin)
          const presses = await Promise.all([pressAgain(order, id), pressAgain(order, id)])
          expect(presses).toEqual(expect.arrayContaining([{ amount_paise: 50_000 }, goneAlready]))
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
          // Nobody is told of what the operator has just done.
          expect(await told(order)).toEqual([])
        })

        it("waits for the next press when Razorpay fails it again as soon as it is sent", async () => {
          const order = await bounced()
          const id = await idOfOffered(order)
          const answered = globalThis.fetch
          jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
            const answer = await answered(input, init)
            if (!String(input).endsWith("/refund")) return answer
            const refund = razorpay.refundsOf(order.razorpay_order).at(-1)!
            refund.status = "failed"
            return Response.json(refund)
          })
          expect(await pressAgain(order, id)).toEqual({
            status: 400,
            said: "Razorpay failed the ₹500 refund again as soon as it was sent, so nothing went. Its dashboard may say why.",
          })
          jest.mocked(globalThis.fetch).mockRestore()
          expect(givenBack(order)).toEqual([])
          expect(await told(order)).toEqual([])
          later(11 * MINUTE)
          expect(await job()).toEqual(reported(order))
          expect(await told(order)).toEqual([waits("₹500")])
          expect(await sendAgain(order)).toEqual({ amount_paise: 50_000 })
          expect(givenBack(order)).toEqual([500])
          expect(await books(order)).toEqual(books500)
        })

        it("has what is still to go sent each time, also when the part from the dashboard fails after the rest went", async () => {
          const order = await paidOrder()
          await refund(order, 1598)
          await eventsHaveRun()
          razorpay.refundsOf(order.razorpay_order)[0]!.status = "failed"
          const part = razorpay.made(order.razorpay_payment, 100_000)
          expect(await sendAgain(order)).toEqual(readFirst("₹1,000", "₹598"))
          expect(await sendAgain(order)).toEqual({ amount_paise: 59_800 })

          part.status = "failed"
          expect((await offered(order)).map(([, amount]) => amount)).toEqual([1000])
          expect(await sendAgain(order)).toEqual({ amount_paise: 100_000 })
          expect(givenBack(order)).toEqual([598, 1000])
          expect(await offered(order)).toEqual([])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1598] })
        })

        it("is one of the order's own refunds, and Razorpay's: any other isn't there to send", async () => {
          const [order, other, cash] = [await bounced(), await bounced(), await cashOrder()]
          await refund(cash, 500, { note: "AXIS123456789012" })
          const { data } = await api.get(
            `/admin/orders/${cash.id}?fields=payment_collections.payments.refunds.id`,
            admin
          )
          const byHand = data.order.payment_collections[0].payments[0].refunds[0].id
          const othersId = await idOfOffered(other)
          for (const [placed, id] of [
            [order, othersId],
            [cash, byHand],
          ] as const) {
            expect((await pressAgain(placed, id)).status).toBe(404)
          }
          expect((await pressAgain(order, "ref%00")).status).toBe(400)
          expect([givenBack(order), givenBack(other)]).toEqual([[], []])
        })
      })

      describe("a backend that dies in the middle", () => {
        /** What a kill leaves in the call to the payment's provider: Medusa's row, and nothing after it. */
        async function diedInRefund(
          { payment }: Placed,
          amount: number,
          note: string | null = null
        ): Promise<string> {
          const id = `ref_KILLED${payment.slice(-10)}`
          await dbConnection.raw(
            `insert into refund (id, amount, raw_amount, payment_id, note, status, created_at, updated_at)
             values (?, ?, ?, ?, ?, 'pending', now(), now())`,
            [id, amount, JSON.stringify({ value: String(amount), precision: 20 }), payment, note]
          )
          return id
        }

        it("of Admin's Refund leaves one that went to the job, which records it, and one that didn't to the operator, who is told", async () => {
          const [went, lost] = [await paidOrder(), await paidOrder()]
          await invoiced(went)
          const receipt = await diedInRefund(went, 500)
          razorpay.made(went.razorpay_payment, 50_000, receipt)
          expect(await page(went)).toEqual({ started: [], owed: 0 })
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${went.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(await books(went)).toEqual(books500)
          expect(await creditNotes(went)).toEqual([500])
          expect(await emails(went)).toHaveLength(1)
          expect(givenBack(went)).toEqual([500])

          offset = 0
          await diedInRefund(lost, 300)
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${lost.id}`, outcome: "done" }])
          expect(await books(lost)).toMatchObject({ transactions: [], refunds: [] })
          expect(givenBack(lost)).toEqual([])
          expect(await sentry.reported(lost.id, "order_id")).toEqual([
            expect.objectContaining({
              value: expect.stringContaining("₹300 refund pressed in Admin never reached Razorpay"),
            }),
          ])
        })

        it("of Admin's Refund leaves the next refund its own amount, and none to the one that never went", async () => {
          const order = await paidOrder()
          await diedInRefund(order, 700)
          later(11 * MINUTE)
          expect(await refund(order, 100)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([100])
          expect(await books(order)).toEqual({
            status: "pending",
            outstanding: 0,
            transactions: [-100],
            refunds: ["succeeded 100"],
          })
          expect(await sentry.reported(order.id, "order_id")).toEqual([
            expect.objectContaining({ value: expect.stringContaining("₹700 refund pressed") }),
          ])
        })

        it("of a cash refund has the transfer written down once, with its own amount, by the next press or by the job", async () => {
          const [first, second] = ["AXIS123456789012", "AXIS987654321098"]
          const [again, another, nobody] = [await cashOrder(), await cashOrder(), await cashOrder()]
          for (const order of [again, another, nobody]) await diedInRefund(order, 500, first)

          expect(await refund(again, 500, { note: first })).toEqual({ status: 200, said: "" })
          expect(await books(again)).toEqual(books500)

          expect(await refund(another, 300, { note: second })).toEqual({ status: 200, said: "" })
          expect(await books(another)).toEqual({
            status: "pending",
            outstanding: 0,
            transactions: [-500, -300],
            refunds: ["succeeded 500", "succeeded 300"],
          })

          await eventsHaveRun()
          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${nobody.id}`, outcome: "done" }])
          expect(await books(nobody)).toEqual(books500)
          await eventsHaveRun()
          expect((await emails(another)).sort()).toEqual([
            expect.stringMatching(/^We've sent your ₹300 refund/),
            expect.stringMatching(/^We've sent your ₹500 refund/),
          ])
        })

        it("of Admin's Refund holds back no cancellation, whose refunds then add up to what was paid", async () => {
          const order = await paidOrder()
          await diedInRefund(order, 500)
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          // Nobody knows of the ₹500 yet, so nobody says that it went.
          expect(await page(order)).toEqual({ started: [1098], owed: 500 })
          expect(await cancelledEmail(order)).toContain("The other ₹500 you paid goes back")

          later(11 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1098, 500])
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-1098, -500] })
          expect(await page(order)).toEqual({ started: [500, 1098], owed: 0 })
        })

        /**
         * A Cancel order whose database goes away once the order's change is open: the change stays, as
         * it does when the backend dies there.
         */
        async function stoppedHalfway(order: Placed) {
          const orders = container.resolve(Modules.ORDER)
          const gone = () => Promise.reject(new Error("Connection terminated unexpectedly"))
          const spies = [
            jest.spyOn(orders, "confirmOrderChange").mockImplementation(gone),
            jest.spyOn(orders, "deleteOrderChanges").mockImplementation(gone),
            jest.spyOn(orders, "deleteOrderTransactions").mockImplementation(gone),
          ]
          expect((await cancel(order)).status).toBe(500)
          for (const spy of spies) spy.mockRestore()
          expect(givenBack(order)).toEqual([1598])
          expect((await books(order)).status).toBe("pending")
        }

        it("of Cancel order lets the operator press it again, and gives nothing back twice", async () => {
          const order = await paidOrder()
          await stoppedHalfway(order)
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          await eventsHaveRun()
          expect(givenBack(order)).toEqual([1598])
          expect(await books(order)).toEqual({
            status: "canceled",
            outstanding: 0,
            transactions: [-1598],
            refunds: ["succeeded 1598"],
          })
          expect(await page(order)).toEqual({ started: [1598], owed: 0 })
        })

        it("isn't needed for its run to end: one whose database never answers is given up, and does nothing more when it comes back", async () => {
          const order = await paidOrder()
          const restore = overrideLongestRun(1_200)
          const payments = container.resolve(Modules.PAYMENT) as unknown as {
            listRefunds: (...asked: unknown[]) => Promise<unknown>
          }
          const listed = payments.listRefunds.bind(payments)
          let asked = 0
          let comeBack: () => void = () => {}
          const back = new Promise<void>((done) => (comeBack = done))
          const spy = jest.spyOn(payments, "listRefunds").mockImplementation(async (...args) => {
            asked += 1
            // Read as the press begins, and again just before it would send.
            if (asked === 3) await back
            return listed(...args)
          })
          try {
            expect(await refund(order, 500)).toEqual({
              status: 400,
              said: "The database or a service stopped answering in the middle of this, so it was given up. Reload the order and look at its refunds under Payments before you press again.",
            })
            spy.mockRestore()
            expect(givenBack(order)).toEqual([])
            // The order is free again, and what was given up sends nothing once it can go on.
            comeBack()
            await sleep(800)
            expect(givenBack(order)).toEqual([])
            expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
            expect(givenBack(order)).toEqual([500])
            expect(await books(order)).toEqual(books500)

            // Cancel order in the same words, before it has begun.
            jest.spyOn(payments, "listRefunds").mockImplementationOnce(() => new Promise(() => {}))
            expect((await cancel(order)).said).toMatch(/so it was given up\./)
            expect(await cancel(order)).toEqual({ status: 200, said: "" })
            expect(givenBack(order)).toEqual([500, 1098])
          } finally {
            restore()
            comeBack()
          }
        })

        /** A call of Medusa's that waits until `goOn`, before or after its work, and then goes on as it was. */
        function heldBack(module: string, method: string, when: "before" | "after") {
          type Call = (...asked: unknown[]) => Promise<unknown>
          const service = container.resolve(module) as unknown as { call: Call }
          const name = method as "call"
          const work = service[name].bind(service)
          let goOn = () => {}
          const gate = new Promise<void>((done) => (goOn = done))
          jest.spyOn(service, name).mockImplementationOnce(async (...asked) => {
            if (when === "before") await gate
            const answer = await work(...asked)
            if (when === "after") await gate
            return answer
          })
          return async () => {
            goOn()
            await sleep(1_500)
          }
        }

        it("isn't needed for the books: what a run wrote that was given up and went on after the next is put right by the job", async () => {
          const order = await paidOrder()
          const restore = overrideLongestRun(1_200)
          const goOn = heldBack(Modules.ORDER, "addOrderTransactions", "before")
          try {
            expect((await refund(order, 500)).said).toMatch(/so it was given up\./)
            expect((await refund(order, 500)).said).toMatch(/went after all.* Nothing was sent now/)
            expect(await books(order)).toEqual(books500)
            await goOn()
            expect((await books(order)).transactions).toEqual([-500, -500])
            expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
            expect(await books(order)).toEqual(books500)
            expect(await job()).toEqual([])
            expect(givenBack(order)).toEqual([500])
          } finally {
            restore()
            await goOn()
          }
        })

        it("isn't needed when such a run took the refund off the order's total a second time either: Admin offers it to nobody", async () => {
          const orders = container.resolve(Modules.ORDER)
          /** What every summary of an order as it is now says is outstanding: Medusa reads any of them. */
          const summaries = async ({ id }: Placed) => {
            const { rows } = await dbConnection.raw(
              `select (s.totals->>'pending_difference')::float as outstanding
               from order_summary s join "order" o on o.id = s.order_id and o.version = s.version
               where o.id = ? and s.deleted_at is null order by 1`,
              [id]
            )
            return rows.map(({ outstanding }: { outstanding: number }) => outstanding)
          }
          for (const leaves of ["a second line", "a second summary alone"] as const) {
            const order = await paidOrder()
            await refund(order, 500)
            if (leaves === "a second line") {
              const change = { order_id: order.id, change_type: OrderChangeType.CREDIT_LINE }
              const { id } = await orders.createOrderChange(change)
              await orders.addOrderAction({
                ...{ order_change_id: id, order_id: order.id, amount: 500 },
                ...{ action: ChangeActionType.CREDIT_LINE_ADD, reference: "payment_collection" },
              })
              await orders.confirmOrderChange(id)
            } else {
              const lower = `totals || '{"current_order_total": 598, "pending_difference": -500}'`
              await dbConnection.raw(
                `insert into order_summary (id, order_id, version, totals)
                 select id || '_2', order_id, version, ${lower} from order_summary
                 where order_id = ? order by version desc limit 1`,
                [order.id]
              )
            }
            expect((await summaries(order))[0]).toBe(-500)
            await redisClient().sadd("refunds-given-up", order.id)
            expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
            expect(await books(order)).toEqual(books500)
            expect(await summaries(order)).toEqual([0])
            expect(await job()).toEqual([])
            expect(givenBack(order)).toEqual([500])
          }
        })

        it("of Cancel order, given up and gone on after another had cancelled it, leaves no piece reserved and no refund written twice", async () => {
          for (const when of ["before", "after"] as const) {
            const order = await paidOrder(2)
            const restore = overrideLongestRun(1_200)
            const goOn = heldBack(Modules.PAYMENT, "refundPayment", when)
            try {
              expect((await cancel(order)).said).toMatch(/so it was given up\./)
              expect(await cancel(order)).toEqual({ status: 200, said: "" })
            } finally {
              restore()
              await goOn()
            }
            // Medusa undoes the steps of such a run, which reserves the pieces again.
            const { data } = await api.get(`/admin/orders/${order.id}?fields=items.id`, admin)
            await container
              .resolve(Modules.INVENTORY)
              .restoreReservationItemsByLineItem(data.order.items.map(({ id }: Placed) => id))
            expect(await reserved(order)).toBe(2)
            await job()
            expect(await reserved(order)).toBe(0)
            expect(await books(order)).toEqual({
              ...{ status: "canceled", outstanding: 0, transactions: [-2998] },
              refunds: ["succeeded 2998"],
            })
            expect(givenBack(order)).toEqual([2998])
            expect(await redisClient().hgetall("cancelling-orders")).toEqual({})
          }
        })

        /** How many of the order's pieces are reserved. */
        async function reserved({ id }: Placed) {
          const { data } = await api.get(`/admin/orders/${id}?fields=items.id`, admin)
          const line_item_id = data.order.items.map((item: { id: string }) => item.id)
          const rows = await container
            .resolve(Modules.INVENTORY)
            .listReservationItems({ line_item_id })
          return rows.reduce((sum, { quantity }) => sum + Number(quantity), 0)
        }
        /** The order is written down as cancelled, and the answer to that is lost: Medusa undoes the rest. */
        function lastWriteUnheard(meanwhile = () => {}) {
          const orders = container.resolve(Modules.ORDER)
          const cancelled = orders.cancel.bind(orders)
          jest.spyOn(orders, "cancel").mockImplementationOnce((async (ids: string[]) => {
            await cancelled(ids)
            meanwhile()
            throw new Error("Connection terminated unexpectedly")
          }) as never)
        }

        it("isn't needed for that either: a Cancel order whose finishing by the job failed too is finished by the next run", async () => {
          const order = await paidOrder()
          const orders = container.resolve(Modules.ORDER)
          const gone = new Error("Connection terminated unexpectedly")
          jest.spyOn(orders, "addOrderTransactions").mockRejectedValueOnce(gone)
          expect((await cancel(order)).status).toBe(500)
          jest.spyOn(orders, "cancel").mockRejectedValueOnce(gone)
          expect(await job()).toEqual([{ key: `cancel:${order.id}`, outcome: "failed" }])
          expect((await books(order)).status).toBe("pending")
          expect(await job()).toEqual([{ key: `cancel:${order.id}`, outcome: "done" }])
          expect(await books(order)).toMatchObject({ status: "canceled", outstanding: 0 })
          expect(givenBack(order)).toEqual([1598])

          // Pressed once more on what is cancelled, it leaves nothing to finish.
          expect((await cancel(order)).status).toBe(400)
          expect(await redisClient().hgetall("cancelling-orders")).toEqual({})
        })

        it("of Cancel order, whose last write went and wasn't heard, leaves the order cancelled, its pieces free and its books right", async () => {
          const order = await paidOrder(2)
          await invoiced(order)
          expect(await reserved(order)).toBe(2)
          lastWriteUnheard()
          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          expect(await reserved(order)).toBe(0)
          expect(await books(order)).toMatchObject({ status: "canceled", outstanding: 0 })
          expect(givenBack(order)).toEqual([2998])
          expect(await books(order)).toMatchObject({ transactions: [-2998] })
          expect(await page(order)).toEqual({ started: [2998], owed: 0 })
          // Medusa took its event back with the rest, so the job sends the email.
          await eventsHaveRun()
          later(11 * MINUTE)
          await job()
          await eventsHaveRun()
          expect(await emails(order)).toEqual(["We've cancelled your order AK-1"])
          expect(await redisClient().hgetall("cancelling-orders")).toEqual({})
        })

        it("isn't needed for that: a Cancel order that failed once the money had gone is finished by the job too", async () => {
          const order = await paidOrder()
          jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect((await cancel(order)).status).toBe(500)
          expect(givenBack(order)).toEqual([1598])
          expect((await books(order)).status).toBe("pending")

          expect(await job()).toEqual([{ key: `cancel:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(await books(order)).toEqual({
            ...{ status: "canceled", outstanding: 0, transactions: [-1598] },
            refunds: ["succeeded 1598"],
          })
          expect(givenBack(order)).toEqual([1598])
          // The refund was written down while the order stood, so its own email may go too.
          expect(await emails(order)).toContain("We've cancelled your order AK-1")

          // One that Medusa refused before any money went leaves the order as it was, and no note.
          const shipped = await paidOrder()
          expect((await shipOrder(api, admin.headers, shipped.id)).status).toBe(200)
          expect((await cancel(shipped)).status).toBe(400)
          expect(await redisClient().hgetall("cancelling-orders")).toEqual({})
        })

        it("of Cancel order, whose last write went and which nobody could read after it, is finished by the job", async () => {
          const order = await paidOrder(2)
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          let reads: jest.SpyInstance | undefined
          lastWriteUnheard(() => {
            reads = jest
              .spyOn(query, "graph")
              .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          })
          expect((await cancel(order)).status).toBe(500)
          reads!.mockRestore()
          expect((await books(order)).status).toBe("canceled")
          expect(await reserved(order)).toBe(2)

          expect((await job())!.find(({ key }) => key.startsWith("cancel"))).toEqual({
            ...{ key: `cancel:${order.id}`, outcome: "done" },
          })
          expect(await reserved(order)).toBe(0)
          expect(await books(order)).toMatchObject({ outstanding: 0, transactions: [-2998] })
          expect(givenBack(order)).toEqual([2998])
        })

        it("isn't what the job meets when the press ends while the job waits for it: nothing is reported, and one that was refused isn't pressed by the job", async () => {
          const [ended, refusedOne] = [await paidOrder(), await paidOrder()]
          for (const { id } of [ended, refusedOne]) {
            await redisClient().hset("cancelling-orders", id, "user_operator")
            const release = await holdLock(container, `shipment:${id}`)
            const looking = job()
            await sleep(400)
            if (id === ended.id) {
              await cancelOrderWorkflow(container).run({ input: { order_id: id } })
            }
            await redisClient().hdel("cancelling-orders", id)
            await release()
            await looking
            expect(await sentry.reported(id, "order_id")).toEqual([])
          }
          expect((await books(ended)).status).toBe("canceled")
          expect((await books(refusedOne)).status).toBe("pending")
          expect(givenBack(refusedOne)).toEqual([])
        })

        it("of Cancel order is finished by the job, when nobody presses it again", async () => {
          const order = await paidOrder()
          await stoppedHalfway(order)
          // Only a backend that died leaves its note of the cancellation under way.
          await redisClient().hset("cancelling-orders", order.id, "user_operator")
          expect(await job()).toEqual([{ key: `cancel:${order.id}`, outcome: "done" }])
          await eventsHaveRun()
          expect(await books(order)).toMatchObject({ status: "canceled", outstanding: 0 })
          expect(givenBack(order)).toEqual([1598])
          expect(await job()).toEqual([])
        })
      })

      describe("the job's look at refunds", () => {
        /** An order whose refund of the cancellation Razorpay refused: the job owes it. */
        async function owed() {
          const order = await paidOrder()
          razorpay.refundMode(order.razorpay_order, "refused")
          await cancel(order)
          await eventsHaveRun()
          razorpay.refundMode(order.razorpay_order, "processed")
          return order
        }

        it("reports an order that another run has had in hand for longer than any run may", async () => {
          const order = await owed()
          later(11 * MINUTE)
          const release = await holdLock(container, `order-refunds:${order.id}`)
          const inHand = [{ key: `refunds:${order.id}`, outcome: "under_way" }]
          expect(await job()).toEqual(inHand)
          expect(await sentry.reported(order.id, "order_id")).toEqual([])
          later(5 * MINUTE)
          expect(await job()).toEqual(inHand)
          // The run it met first may have been at its very end then.
          expect(await sentry.reported(order.id, "order_id")).toEqual([])
          later(5 * MINUTE)
          expect(await job()).toEqual(inHand)
          const told = {
            label: "refund_failed",
            value:
              "Another run has had this order's refunds in hand for longer than any may, so nothing of them is done. Restart the backend",
          }
          expect(await sentry.reported(order.id, "order_id")).toEqual([told])
          // It is found every five minutes, and heard of twice a day.
          for (let run = 0; run < 7; run += 1) {
            later(5 * MINUTE)
            expect(await job()).toEqual(inHand)
          }
          expect(await sentry.reported(order.id, "order_id")).toEqual([told, told])
          await release()
          later(5 * MINUTE)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(givenBack(order)).toEqual([1598])
        })

        it("leaves an order that a press has in hand to that press, and a press that finds the job at it reads so", async () => {
          const order = await owed()
          later(11 * MINUTE)
          const release = await holdLock(container, `order-refunds:${order.id}`)
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "under_way" }])
          expect((await refund(order, 1598)).said).toMatch(/^Another refund or cancellation/)
          expect(givenBack(order)).toEqual([])
          await release()

          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
          expect(givenBack(order)).toEqual([1598])
        })

        it("asks a Razorpay that can't be reached for one order in a run, and the next run for the other", async () => {
          const orders = [await owed(), await owed()]
          for (const { razorpay_order } of orders) razorpay.outage(razorpay_order, "down")
          later(11 * MINUTE)
          const tried = [...(await job())!, ...(await job())!]
          expect(tried.map(({ outcome }) => outcome)).toEqual(["failed", "failed"])
          expect(tried.map(({ key }) => key).sort()).toEqual(
            orders.map(({ id }) => `refunds:${id}`).sort()
          )
          expect(await job()).toEqual([])
          expect(await sentry.reported(orders[0]!.id, "order_id")).toEqual([
            { label: "refund_failed", value: "Razorpay is unavailable (paymentRefunds)" },
          ])

          for (const { razorpay_order } of orders) razorpay.outage(razorpay_order, "up")
          later(HOUR)
          expect(await job()).toHaveLength(2)
          expect(orders.flatMap(givenBack)).toEqual([1598, 1598])
        })

        it("that fails holds back no email, and is reported", async () => {
          const order = await owed()
          const emailKey = `cancelled:${order.id}`
          await dbConnection.raw("delete from notification where idempotency_key = ?", [emailKey])
          later(11 * MINUTE)
          const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
          jest.mocked(logger.error).mockClear()
          jest
            .spyOn(redisClient(), "hgetall")
            .mockRejectedValueOnce(new Error("Connection is closed."))
          expect(await job()).toEqual([{ key: emailKey, outcome: "done" }])
          expect(jest.mocked(logger.error).mock.calls).toEqual([
            ["follow_ups_failed part=refunds cause=Error"],
          ])
          expect(await job()).toEqual([{ key: `refunds:${order.id}`, outcome: "done" }])
        })
      })

      describe("a refund made before the piece came back", () => {
        /** Two pieces that were delivered. */
        async function deliveredPair() {
          const order = await paidOrder(2)
          const shipped = await shipOrder(api, admin.headers, order.id)
          expect(shipped.status).toBe(200)
          const [row] = await container
            .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
            .listShipments({ order_id: order.id })
          await scan(row!.awb!, "PICKED UP")
          await scan(row!.awb!, "DELIVERED")
          return order
        }
        async function scan(awb: string, status: string) {
          const key = String(process.env.SHIPROCKET_WEBHOOK_TOKEN)
          const body = await courierScan(awb, status)
          await api.post("/webhooks/courier-events", body, { headers: { "x-api-key": key } })
        }
        /** What Admin's own page offers to give back, by its read of the order. */
        async function offered({ id }: Placed) {
          const { data } = await api.get(`/admin/orders/${id}?fields=total,summary.*`, admin)
          return Math.max(-Number(data.order.summary.pending_difference), 0)
        }
        /** Pieces asked back in Admin. Answers the return, whose pieces come in one or more parcels. */
        async function askedBack({ id }: Placed, quantity: number) {
          const { data } = await api.get(`/admin/orders/${id}?fields=items.id`, admin)
          const item = data.order.items[0].id
          const { data: places } = await api.get("/admin/stock-locations?fields=id", admin)
          const location_id = places.stock_locations[0].id
          const created = await api.post("/admin/returns", { order_id: id, location_id }, admin)
          const path = `/admin/returns/${created.data.return.id}`
          await api.post(`${path}/request-items`, { items: [{ id: item, quantity }] }, admin)
          await api.post(`${path}/request`, {}, admin)
          return {
            async received(quantity: number) {
              await api.post(`${path}/receive`, {}, admin)
              await api.post(`${path}/receive-items`, { items: [{ id: item, quantity }] }, admin)
              await api.post(`${path}/receive/confirm`, {}, admin)
              await eventsHaveRun()
            },
          }
        }
        /** One piece asked back in Admin, and received. */
        const oneBack = async (order: Placed) => (await askedBack(order, 1)).received(1)

        it("isn't made again when Admin offers it once the piece is back, unless the operator says that it is meant", async () => {
          const order = await deliveredPair()
          expect(await refund(order, 1499)).toEqual({ status: 200, said: "" })
          await oneBack(order)
          expect(await books(order)).toMatchObject({ outstanding: -1499 })

          const refused = {
            status: 400,
            said: "Nothing was sent. ₹1,499 of this order went back before anything was owed, and Admin leaves that out when it offers ₹1,499: nothing more is owed. If you mean to give more than that, such as the delivery, choose a refund reason and press Refund again.",
          }
          expect(await refund(order, 1499)).toEqual(refused)
          expect(await refund(order, 1499)).toEqual(refused)
          expect(givenBack(order)).toEqual([1499])
          await eventsHaveRun()
          expect(await creditNotes(order)).toEqual([1499])

          const { data } = await api.get("/admin/refund-reasons", admin)
          const refund_reason_id = data.refund_reasons[0].id
          expect(await refund(order, 200, { refund_reason_id })).toMatchObject({ status: 400 })
          expect(await refund(order, 200, { refund_reason_id })).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([1499, 200])
        })

        it("is taken off the price of the piece when it was for part of it", async () => {
          const order = await deliveredPair()
          await refund(order, 500)
          await oneBack(order)
          expect(await refund(order, 1499)).toMatchObject({
            status: 400,
            said: expect.stringContaining("when it offers ₹1,499: refund ₹999."),
          })
          expect(await refund(order, 999)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([500, 999])
          // Now the ₹500 were for the piece, so Admin offers nothing more.
          expect(await books(order)).toMatchObject({ outstanding: 0 })
        })

        it("isn't made for a piece that is asked back and isn't here yet, unless the operator says that it is meant", async () => {
          const order = await deliveredPair()
          const back = await askedBack(order, 2)
          expect(await offered(order)).toBe(2998)
          expect(await refund(order, 1499)).toEqual({
            status: 400,
            said: "Nothing was sent. Admin offers ₹2,998, and ₹2,998 of that is for pieces that aren't back yet: nothing is owed until you have received them. If you mean to give the money before that, choose a refund reason and press Refund again.",
          })

          await back.received(1)
          expect(await refund(order, 2998)).toEqual({
            status: 400,
            said: "Nothing was sent. Admin offers ₹2,998, and ₹1,499 of that is for pieces that aren't back yet: refund ₹1,499 now, and the rest once you have received them. If you mean to give the money before that, choose a refund reason and press Refund again.",
          })
          expect(givenBack(order)).toEqual([])
          expect(await refund(order, 1499)).toEqual({ status: 200, said: "" })
          expect(await offered(order)).toBe(1499)

          expect(await refund(order, 1499)).toMatchObject({ status: 400 })
          const { data } = await api.get("/admin/refund-reasons", admin)
          const refund_reason_id = data.refund_reasons[0].id
          expect(await refund(order, 1499, { refund_reason_id })).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([1499, 1499])
          await back.received(1)
          expect(await books(order)).toMatchObject({ outstanding: 0 })
        })

        it("leaves the ordinary order of things alone: the piece first, then its refund, whole or in parts", async () => {
          const order = await deliveredPair()
          await oneBack(order)
          expect(await refund(order, 1000)).toEqual({ status: 200, said: "" })
          expect(await refund(order, 499)).toEqual({ status: 200, said: "" })
          expect(await books(order)).toMatchObject({ outstanding: 0 })
          expect(await refund(order, 200)).toMatchObject({ status: 400 })
          expect(givenBack(order)).toEqual([1000, 499])
          const { data } = await api.get("/admin/refund-reasons", admin)
          const refund_reason_id = data.refund_reasons[0].id
          expect(await refund(order, 200, { refund_reason_id })).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([1000, 499, 200])
        })
      })

      describe("store credit, which the store hasn't got", () => {
        /** The order's credit lines, in rupees, each of which Medusa takes off its total. */
        async function creditLines({ id }: Placed) {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: ["credit_lines.amount"],
            filters: { id },
          })
          const { credit_lines } = data[0] as unknown as { credit_lines?: { amount: unknown }[] }
          return (credit_lines ?? []).map(({ amount }) => Number(amount))
        }

        it("is refused in words, so what the order owes stays owed until the payment gives it back", async () => {
          const order = await paidOrder(2)
          const { data } = await api.get(`/admin/orders/${order.id}?fields=items.id`, admin)
          const edit = `/admin/order-edits/${order.id}`
          await press("/admin/order-edits", { order_id: order.id })
          await press(`${edit}/items/item/${data.order.items[0].id}`, { quantity: 1 })
          expect(await press(`${edit}/confirm`, {})).toMatchObject({ status: 200 })
          expect(await books(order)).toMatchObject({ outstanding: -1499 })

          // As Admin's form would post it beside Medusa's loyalty plugin.
          const credit = { amount: -1499, reference: "refund", reference_id: order.id }
          expect(await press(`/admin/orders/${order.id}/credit-lines`, credit)).toEqual({
            status: 400,
            said: "Nothing was saved. The store has no store credit, and this would end what the order owes with no money going back. Refund the order's payment instead, under Payments on its page.",
          })

          expect(await books(order)).toMatchObject({ outstanding: -1499 })
          expect(await creditLines(order)).toEqual([])
          expect(await refund(order, 1499)).toEqual({ status: 200, said: "" })
          expect(givenBack(order)).toEqual([1499])
          expect(await books(order)).toMatchObject({ outstanding: 0 })
        })

        it("is another thing than the credit lines that Medusa writes itself, for a refund that nothing was owed for and for a cancellation", async () => {
          const order = await paidOrder()
          expect(await refund(order, 500)).toEqual({ status: 200, said: "" })
          expect(await creditLines(order)).toEqual([500])

          expect(await cancel(order)).toEqual({ status: 200, said: "" })
          expect(await creditLines(order)).toEqual([500, 1098])
          expect(givenBack(order)).toEqual([500, 1098])
        })
      })
    })
  },
})
