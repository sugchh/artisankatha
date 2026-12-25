import { isAllIn, isEmpty } from "../received-returns"

// Whether every piece of a return is in (ADR 0192). Medusa writes the last go of a return over those
// before it, so its own status says "partially_received" of one that came in two goes.

const go = (quantity: number, action = "RECEIVE_RETURN_ITEM") => ({
  actions: [{ action, details: { quantity } }],
})
const asked = (quantity: number, status = "partially_received") => ({
  ...{ status, items: [{ quantity }] },
})

it("a return is in once its goes add up to what it asked back, the damaged pieces too", () => {
  expect(isAllIn(asked(3, "requested"), [])).toBe(false)
  expect(isAllIn(asked(3), [go(1)])).toBe(false)
  expect(isAllIn(asked(3), [go(1), go(1, "RECEIVE_DAMAGED_RETURN_ITEM")])).toBe(false)
  expect(isAllIn(asked(3), [go(1), go(2, "RECEIVE_DAMAGED_RETURN_ITEM")])).toBe(true)
  // A return's fee is no piece of it.
  expect(isAllIn(asked(1), [go(1, "SHIPPING_ADD")])).toBe(false)
})

it("a return is in when Medusa says so", () => {
  expect(isAllIn(asked(2, "received"), [])).toBe(true)
})

it("a receive is empty while no piece is typed into it, neither a whole one nor a damaged one", () => {
  expect(isEmpty({})).toBe(true)
  expect(isEmpty({ actions: [] })).toBe(true)
  expect(isEmpty(go(1, "SHIPPING_ADD"))).toBe(true)
  expect(isEmpty(go(1))).toBe(false)
  expect(isEmpty(go(1, "RECEIVE_DAMAGED_RETURN_ITEM"))).toBe(false)
})

it("a return whose own row a run that died never wrote is received once more", () => {
  expect(isAllIn(asked(2, "requested"), [go(2)])).toBe(false)
})
