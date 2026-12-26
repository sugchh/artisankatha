import { CLIENT_IP_HEADER, PaymentAttemptResponse, toPaise } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { setupStore } from "../../src/scripts/setup-store"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { orderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"

jest.setTimeout(300_000)

// Many shoppers behind one address, as a mobile carrier gives it, paying at the same time (ADR 0210):
// the booted backend on its real routes, with an account and a bag for each shopper. What one bag and
// one attempt may do is checkout.spec.ts's and checkout-confirm.spec.ts's, and what one account may is
// pay-limits.spec.ts's.
//
// The case holds on a machine of any speed. The store's clock stands still, so no hold ends while it
// runs, and the counts' own ten minutes run in Redis: a slow run can only start a new count.

const KOLKATA = "700029"
const SHOPPERS = 20
const PRESSES_EACH = 5
/** What the payment-confirming page asks in its minute: at once, and then every 3 seconds (ADR 0138). */
const READS_OF_A_PAGE = 21
/** So many requests at a time, well within the ten connections of the test database's pool. */
const AT_ONCE = 4

const razorpay = standInRazorpay()
standInShiprocket()

type Caller = Readonly<{ headers: Record<string, string> }>
type Bag = Readonly<{ cartId: string; as: Caller; total: number }>
type Attempt = Readonly<{ attempt_id: string; as: Caller }>
type Answer = Readonly<{ status: number; data: unknown }>

/** Does the same for each, a few at a time: the answers, in the same order. */
async function forEachOf<T, A>(all: readonly T[], act: (one: T) => Promise<A>): Promise<A[]> {
  const answers: A[] = []
  for (let from = 0; from < all.length; from += AT_ONCE) {
    answers.push(...(await Promise.all(all.slice(from, from + AT_ONCE).map(act))))
  }
  return answers
}
/** The crowd, so many times over: each shopper's turn comes round before anyone's next. */
const rounds = <T>(crowd: readonly T[], times: number): T[] =>
  Array.from({ length: times }, () => crowd).flat()

/** How many answers there were of each status. */
const statuses = (answers: readonly Answer[]) =>
  answers.reduce<Record<number, number>>(
    (count, { status }) => ({ ...count, [status]: (count[status] ?? 0) + 1 }),
    {}
  )

medusaIntegrationTestRunner({
  moduleName: "crowd",
  testSuite: ({ api, getContainer }) => {
    describe("a crowd of shoppers behind one address", () => {
      const address = clientIp()
      /** An account of its own with a bag ready to pay for. */
      let newBag: () => Promise<Bag>
      let bags: Bag[]
      let restoreClock: () => void = () => {}

      const from = ({ headers }: Caller) => ({
        headers: { ...headers, [CLIENT_IP_HEADER]: address },
        validateStatus: () => true,
      })
      const pressPay = ({ cartId, as, total }: Bag): Promise<Answer> =>
        api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider: "razorpay", total_paise: toPaise(total) },
          from(as)
        )
      const confirm = ({ attempt_id, as }: Attempt): Promise<Answer> =>
        api.post(`/store/payment-attempts/${attempt_id}/confirm`, {}, from(as))
      const read = ({ attempt_id, as }: Attempt): Promise<Answer> =>
        api.get(`/store/payment-attempts/${attempt_id}`, from(as))

      beforeAll(async () => {
        const opened = new Date()
        restoreClock = overrideClock(() => opened)
        const container = getContainer()
        const { publishableKey } = await setupStore(container)
        const headers = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const placer = orderPlacer({ api, headers, regionId: regions[0]!.id, razorpay })
        const piece = await createPiece(container, await catalogFixture(container), {
          ...{ handle: "crowd-diary", title: "Kantha Diary", sku: "KANTHA-DIA-001", price: 299 },
          stocked: SHOPPERS,
        })
        newBag = async () =>
          placer.deliveredBag([{ piece }], KOLKATA, await accountHolder(api, headers))
      })
      // A hook of its own, so the twenty accounts have the whole time that a hook gets.
      beforeAll(async () => {
        bags = await forEachOf(Array.from({ length: SHOPPERS }), newBag)
      })
      afterAll(() => restoreClock())

      it("can each press Pay, ask for the confirm and wait on the payment-confirming page: every request is answered", async () => {
        const presses = await forEachOf(rounds(bags, PRESSES_EACH), pressPay)

        expect(statuses(presses)).toEqual({ 200: 100 })
        // Each press reached the start: a shopper's five answer the one attempt that holds their piece.
        const started = presses.map(({ data }) => PaymentAttemptResponse.parse(data).attempt_id)
        const attempts = bags.map(({ as }, at) => ({ attempt_id: started[at]!, as }))
        const each = attempts.map(({ attempt_id }) => attempt_id)
        expect(new Set(each).size).toBe(SHOPPERS)
        expect(started).toEqual(rounds(each, PRESSES_EACH))

        const confirms = await forEachOf(rounds(attempts, PRESSES_EACH), confirm)
        const reads = await forEachOf(rounds(attempts, READS_OF_A_PAGE), read)

        expect({ confirms: statuses(confirms), reads: statuses(reads) }).toEqual({
          confirms: { 200: 100 },
          reads: { 200: 420 },
        })
      })
    })
  },
})
