import type { MedusaContainer } from "@medusajs/framework/types"

import { untilItsEnd } from "../../../lib/lease"
import type { ShipmentRow } from "../../../modules/logistics/service"
import {
  ShiprocketError,
  type FoundOrder,
  type ShiprocketShipments,
} from "../../../modules/shiprocket/client"
import { ReferenceTaken, advanceShipment, type CourierStep } from "../steps/courier-step"

// The seam is the pattern every courier step of `prepareShipmentWorkflow`
// shares (04 D.4; ADR-131): the row store and the courier are stubs, so a
// step's skip, its success, its failure and its recovery of a booking whose
// answer was lost are each read off what the row stores. The steps' wiring
// to Shiprocket is proved by integration-tests/http/shipment.spec.ts.

const row = (more: Partial<ShipmentRow> = {}) =>
  ({
    id: "shp_1",
    sr_order_ref: "AK-1042",
    sr_order_id: "16161616",
    sr_shipment_id: "15151515",
    awb: null,
    stage: "order_created",
    last_error: null,
    ...more,
  }) as ShipmentRow

function harness(found: FoundOrder | null | "unavailable" = null) {
  const writes: Record<string, unknown>[] = []
  const container = {
    resolve: () => ({
      updateShipments: async (update: Record<string, unknown>) => {
        writes.push(update)
        return { ...row(), ...update }
      },
    }),
  } as unknown as MedusaContainer
  const lookups: string[] = []
  const courier = {
    findOrder: async (reference: string) => {
      lookups.push(reference)
      if (found === "unavailable") throw new ShiprocketError("unavailable", "down")
      return found
    },
  } as unknown as ShiprocketShipments
  return { container, courier, writes, lookups }
}

const awbStep = (call: CourierStep["call"]): CourierStep => ({
  name: "Assigning the AWB",
  done: (current) => current.awb !== null,
  call,
  recover: (found, current) =>
    found.shipmentId === current.sr_shipment_id && found.awb
      ? { awb: found.awb, stage: "awb_assigned" }
      : null,
})

const refused = async () => {
  throw new ShiprocketError("refused", "Oops! Cannot reassign courier for this shipment.")
}

describe("advanceShipment", () => {
  it("skips a step the row has passed, calling nobody", async () => {
    const { container, courier, writes } = harness()
    const call = jest.fn()
    const done = row({ awb: "700000000001", stage: "awb_assigned" })
    expect((await advanceShipment(container, courier, done, awbStep(call))).output).toBe(done)
    expect(call).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  it("stores what a step's call answered with its stage, and clears the last error", async () => {
    const { container, courier, writes } = harness()
    await advanceShipment(
      container,
      courier,
      row({ last_error: "Assigning the AWB failed: earlier" }),
      awbStep(async () => ({ awb: "700000000001", stage: "awb_assigned" }))
    )
    expect(writes).toEqual([
      { id: "shp_1", awb: "700000000001", stage: "awb_assigned", last_error: null },
    ])
  })

  it("stores which step failed in Shiprocket's words, and refuses the press with them", async () => {
    const { container, courier, writes } = harness(null)
    await expect(
      advanceShipment(container, courier, row(), awbStep(refused))
    ).rejects.toMatchObject({
      message:
        "Assigning the AWB failed: Oops! Cannot reassign courier for this shipment. Press Resume shipment to try again.",
    })
    expect(writes).toEqual([
      {
        id: "shp_1",
        last_error: "Assigning the AWB failed: Oops! Cannot reassign courier for this shipment.",
      },
    ])
  })

  it("recovers a refused step from the order Shiprocket holds under the reference, when it already did what was asked", async () => {
    const { container, courier, writes, lookups } = harness({
      orderId: "16161616",
      shipmentId: "15151515",
      awb: "700000000009",
      pickupBooked: false,
    })
    await advanceShipment(container, courier, row(), awbStep(refused))
    expect(lookups).toEqual(["AK-1042"])
    expect(writes).toEqual([
      { id: "shp_1", awb: "700000000009", stage: "awb_assigned", last_error: null },
    ])
  })

  it("keeps the refusal when Shiprocket holds nothing that answers the step, or cannot be asked", async () => {
    for (const found of [
      null,
      { orderId: "16161616", shipmentId: "15151515", awb: null, pickupBooked: false },
      "unavailable" as const,
    ]) {
      const { container, courier, writes } = harness(found)
      await expect(
        advanceShipment(container, courier, row(), awbStep(refused))
      ).rejects.toMatchObject({
        message: expect.stringMatching(/^Assigning the AWB failed: Oops!/),
      })
      expect(writes).toHaveLength(1)
    }
  })

  // The store's own cases (ADR 0171): the account holds the old store's orders, numbered alike.
  describe("with an order of another's under the reference", () => {
    const found: FoundOrder = {
      ...{ orderId: "9", shipmentId: "8", awb: null, pickupBooked: false },
      ...{ paymentMethod: "Prepaid", total: 250, pincode: "400001" },
    }
    const orderStep = (mine: boolean): CourierStep => ({
      name: "Creating the Shiprocket order",
      done: () => false,
      call: refused,
      recover: () => (mine ? { sr_order_id: "9", stage: "order_created" } : null),
      another: ({ total }) => `it has another, of ${total}`,
    })
    const fresh = row({ sr_order_id: null, sr_shipment_id: null, stage: "draft" })

    it("ends the row and says whose order it is, since the reference is never free again", async () => {
      const { container, courier, writes } = harness(found)
      const failure = "Creating the Shiprocket order failed: it has another, of 250"
      await expect(
        advanceShipment(container, courier, fresh, orderStep(false))
      ).rejects.toMatchObject({ message: `${failure}.` })
      expect(writes).toEqual([{ id: "shp_1", stage: "cancelled", last_error: failure }])
    })

    it("ends the row the same way when the call itself found it, with nothing refused", async () => {
      const { container, courier, writes, lookups } = harness(null)
      const step = {
        ...orderStep(false),
        call: async () => {
          throw new ReferenceTaken("it has another, of 250")
        },
      }
      const failure = "Creating the Shiprocket order failed: it has another, of 250"
      await expect(advanceShipment(container, courier, fresh, step)).rejects.toMatchObject({
        message: `${failure}.`,
      })
      expect(writes).toEqual([{ id: "shp_1", stage: "cancelled", last_error: failure }])
      expect(lookups).toEqual([])
    })

    it("says nothing of it when the order is this booking, or when Shiprocket holds none", async () => {
      const own = harness(found)
      await advanceShipment(own.container, own.courier, fresh, orderStep(true))
      expect(own.writes).toMatchObject([{ sr_order_id: "9", last_error: null }])
      const none = harness(null)
      await expect(
        advanceShipment(none.container, none.courier, fresh, orderStep(false))
      ).rejects.toMatchObject({ message: expect.stringMatching(/Press Resume shipment to try/) })
      expect(none.writes).toEqual([{ id: "shp_1", last_error: expect.any(String) }])
    })
  })

  it("never looks a booking up after an outage, which may still be answered", async () => {
    const { container, courier, lookups } = harness(null)
    await expect(
      advanceShipment(
        container,
        courier,
        row(),
        awbStep(async () => {
          throw new ShiprocketError("unavailable", "the courier API is unavailable (awb)")
        })
      )
    ).rejects.toMatchObject({ message: expect.stringMatching(/unavailable/) })
    expect(lookups).toEqual([])
  })
})

it("keeps nothing on the row of an answer that came once its press was given up: the next press looks it up", async () => {
  for (const comes of ["done", "refused"] as const) {
    const { container, courier, writes, lookups } = harness()
    let answer: () => void = () => {}
    const late = awbStep(
      () =>
        new Promise((done, refuse) => {
          const no = new ShiprocketError("refused", "AWB is already assigned")
          answer = () => (comes === "done" ? done({ awb: "1", stage: "awb_assigned" }) : refuse(no))
        })
    )
    const press = untilItsEnd(() => advanceShipment(container, courier, row(), late), {
      longestMs: 20,
    })
    await expect(press).rejects.toThrow(/^given up/)
    answer()
    await new Promise((done) => setImmediate(done))
    expect({ writes, lookups }).toEqual({ writes: [], lookups: [] })
  }
})
