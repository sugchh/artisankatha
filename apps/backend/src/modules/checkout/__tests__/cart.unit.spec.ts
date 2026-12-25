import type { Query } from "../../../lib/warehouse"
import { attemptContentOf, holdsSessionOf, readAttemptCart, readCartOrder } from "../cart"
import { contentHashOfCart } from "../content-hash"

// The store's own cases (ADR 0137): a cart's content is shaped once. The start hashes the cart that
// readAttemptCart reads through Query, and the order hook hashes the cart Medusa hands it, through
// attemptContentOf; fed the same row, the two must agree, or every order would be refused as
// superseded.

/** A cart as Query answers the start's read, with the fields Medusa's order hook also holds. */
const ROW = {
  id: "cart_01TEST",
  customer_id: "cus_01TEST",
  customer: { has_account: true },
  completed_at: null,
  total: "1598.625",
  metadata: { v: 1, attempt_id: "pa_01TEST", promise: null },
  items: [
    {
      id: "cali_02",
      variant_id: "variant_basket",
      quantity: 2,
      variant: {
        manage_inventory: true,
        allow_backorder: false,
        inventory_items: [{ inventory_item_id: "iitem_basket", required_quantity: 1 }],
      },
    },
    {
      id: "cali_01",
      variant_id: null,
      quantity: "1",
      variant: { manage_inventory: false, allow_backorder: false, inventory_items: [] },
    },
    null,
  ],
  shipping_address: {
    first_name: "Asha",
    postal_code: "700029",
    province: "in-wb",
    metadata: { v: 1, landmark: null },
  },
  shipping_methods: [{ id: "casm_01" }],
  payment_collection: { id: "pay_col_01", payment_sessions: [{ id: "payses_01" }] },
}

/** A Query that answers every read with these rows. */
function answering(rows: unknown[]): Query {
  return { graph: async () => ({ data: rows }) } as unknown as Query
}

describe("a cart's content", () => {
  it("is the same for the start's read and for the order hook's cart, so their hashes agree", async () => {
    const read = await readAttemptCart(answering([ROW]), ROW.id)

    for (const provider of ["razorpay", "cod"] as const) {
      expect(contentHashOfCart(read, provider)).toBe(
        contentHashOfCart(attemptContentOf(ROW), provider)
      )
    }
    expect(attemptContentOf(ROW)).toEqual({
      lines: [
        { variant_id: "variant_basket", quantity: 2 },
        { variant_id: "cali_01", quantity: 1 },
      ],
      amount_paise: 159_863,
      postal_code: "700029",
      province: "in-wb",
    })
  })

  // The store's own (ADR 0195).
  it("has the delivery address's mobile number, for the start and the hook alike", async () => {
    const phone = "+919876543210"
    const row = { ...ROW, shipping_address: { ...ROW.shipping_address, phone } }

    expect(attemptContentOf(row).phone).toBe(phone)
    expect((await readAttemptCart(answering([row]), ROW.id)).phone).toBe(phone)
  })

  it("reads no PIN code or state while the cart has no address, for the start and the hook alike", async () => {
    const bare = { ...ROW, shipping_address: null }
    const read = await readAttemptCart(answering([bare]), ROW.id)

    expect(attemptContentOf(bare)).toMatchObject({ postal_code: null, province: null })
    expect(contentHashOfCart(read, "cod")).toBe(contentHashOfCart(attemptContentOf(bare), "cod"))
  })

  it("reads the start's facts: the account, the payment sessions, and each inventory item's need", async () => {
    const read = await readAttemptCart(answering([ROW]), ROW.id)

    expect(read).toMatchObject({
      customer_id: "cus_01TEST",
      has_account: true,
      completed: false,
      has_shipping_method: true,
      payment_collection_id: "pay_col_01",
      payment_session_ids: ["payses_01"],
      needs: [{ inventory_item_id: "iitem_basket", quantity: 2, allow_backorder: false }],
    })
  })
})

describe("the order a cart became", () => {
  it("names its order and the attempt in its metadata, or none while the cart is no order", async () => {
    const link = {
      order_id: "order_01",
      order: { metadata: { v: 1, attempt_id: "pa_01", promise: null } },
    }

    expect(await readCartOrder(answering([link]), "cart_01")).toEqual({
      order_id: "order_01",
      attempt_id: "pa_01",
    })
    expect(await readCartOrder(answering([]), "cart_01")).toBeNull()
  })
})

// ADR 0190: Medusa deletes a bag's payment session when its total changes, and never brings it back.
describe("whose payment session a cart holds", () => {
  it("is the attempt's own while the cart holds that one alone, and never while it holds none", () => {
    const attempt = { payment_session_id: "payses_01" }

    expect(holdsSessionOf(attempt, ["payses_01"])).toBe(true)
    expect(holdsSessionOf(attempt, [])).toBe(false)
    expect(holdsSessionOf(attempt, ["payses_02"])).toBe(false)
    expect(holdsSessionOf(attempt, ["payses_01", "payses_02"])).toBe(false)
    // A start that died before its session was recorded.
    expect(holdsSessionOf({ payment_session_id: null }, ["payses_01"])).toBe(false)
    expect(holdsSessionOf({ payment_session_id: null }, [])).toBe(false)
  })
})
