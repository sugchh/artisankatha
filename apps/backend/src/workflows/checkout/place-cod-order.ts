import { CASH_ON_DELIVERY } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  completeCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

import { refuseCash } from "../../lib/cash"
import { Refusal } from "../../lib/errors"
import { paiseOf } from "../../lib/money"

// A cash-on-delivery order in one request (ADR 0100): the cart's checks, a cash payment session,
// then Medusa's own completion, which runs the order hook and authorises the session. A step that
// fails undoes the steps before it, so a refused order leaves no session behind.

export type PlaceCodOrderInput = Readonly<{
  cart_id: string
  /** The total the checkout page showed, in paise. */
  total_paise: number
}>

/** What the workflow reads of the cart. */
type Cart = { total: BigNumberInput; payment_collection?: { id: string } | null }

/**
 * Refuses the order before anything is written: a total that moved since the page showed it, then
 * a bag that the cash rule refuses, each with the shopper's sentence.
 */
const refuseMovedTotalOrCashStep = createStep(
  "refuse-moved-total-or-cash",
  async (
    { cart, cart_id, total_paise }: { cart: Cart; cart_id: string; total_paise: number },
    { container }
  ) => {
    if (paiseOf(cart.total) !== total_paise) throw new Refusal("total_changed")
    await refuseCash(container, cart_id)
    return new StepResponse(undefined)
  }
)

export const placeCodOrderWorkflow = createWorkflow(
  "place-cod-order",
  function (input: PlaceCodOrderInput) {
    // The cart's lock, which Medusa's completion takes on its own route and leaves to the workflow
    // that runs it as a step: one press of a cart at a time, and no other change to the cart while
    // it becomes an order.
    acquireLockStep({ key: input.cart_id, timeout: 30, ttl: 120 })
    const { data: placed } = useQueryGraphStep({
      entity: "order_cart",
      fields: ["order_id"],
      filters: { cart_id: input.cart_id },
    }).config({ name: "placed-order" })
    const { data: cart } = useQueryGraphStep({
      entity: "cart",
      fields: ["total", "payment_collection.id"],
      filters: { id: input.cart_id },
      options: { isList: false, throwIfKeyNotFound: true },
    }).config({ name: "cart-to-order" })

    // A press that comes second, at once or later, finds the order the first one placed.
    const unplaced = transform({ placed }, ({ placed }) => placed.length === 0)
    when("checks", { unplaced }, ({ unplaced }) => unplaced).then(() => {
      refuseMovedTotalOrCashStep({
        cart: cart as Cart,
        cart_id: input.cart_id,
        total_paise: input.total_paise,
      })
    })
    // A cart that started an online payment has a collection already, and keeps it.
    const opened = when(
      "no-payment-collection",
      { unplaced, cart },
      ({ unplaced, cart }) => unplaced && !cart.payment_collection
    ).then(() =>
      createPaymentCollectionForCartWorkflow.runAsStep({ input: { cart_id: input.cart_id } })
    )
    const created = when("order", { unplaced }, ({ unplaced }) => unplaced).then(() => {
      const payment_collection_id = transform(
        { cart, opened },
        ({ cart, opened }) => cart.payment_collection?.id ?? opened!.id
      )
      // Medusa deletes the collection's other sessions, such as an online one, first.
      createPaymentSessionsWorkflow.runAsStep({
        input: { payment_collection_id, provider_id: CASH_ON_DELIVERY },
      })
      return completeCartWorkflow.runAsStep({ input: { id: input.cart_id } })
    })
    releaseLockStep({ key: input.cart_id })

    const order = transform({ placed, created }, ({ placed, created }) => ({
      id: placed[0]?.order_id ?? created!.id,
    }))
    return new WorkflowResponse(order)
  }
)
