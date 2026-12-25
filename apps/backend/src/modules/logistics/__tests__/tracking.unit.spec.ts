import {
  courierEventTime,
  courierStatusFamily,
  planTrackingEvent,
  returningAtAfter,
  wayBackOf,
  type ReturnFacts,
  type TrackedFulfilment,
  type TrackedShipment,
} from "../tracking"

// The rules of a courier event that need no database or courier (04 D.4,
// F.3; 03 §5.5): Shiprocket's status labels mapped by their words, never by
// a numeric id, whatever spelling an endpoint uses; the time the courier
// reported, in IST; and what one event does to a shipment and its
// fulfilment. The webhook route and the workflow are proved on the booted
// backend by integration-tests/http/courier.spec.ts.

describe("courierStatusFamily", () => {
  it("maps the labels that move an order, in every spelling Shiprocket's endpoints use", () => {
    for (const label of ["PICKED UP", "Picked Up", "picked_up", " Shipped ", "SHIPPED"]) {
      expect(courierStatusFamily(label)).toBe("shipped")
    }
    for (const label of ["DELIVERED", "Delivered"]) {
      expect(courierStatusFamily(label)).toBe("delivered")
    }
    for (const label of ["RTO DELIVERED", "RTO Delivered", "RTO_DELIVERED"]) {
      expect(courierStatusFamily(label)).toBe("rto_delivered")
    }
    for (const label of ["CANCELED", "Canceled", "Cancelled", "CANCELLED_BEFORE_DISPATCHED"]) {
      expect(courierStatusFamily(label)).toBe("cancelled")
    }
  })

  it("leaves every other label to be stored as text, never guessed from a word it contains", () => {
    for (const label of [
      "IN TRANSIT",
      "OUT FOR DELIVERY",
      "Undelivered",
      "RTO INITIATED",
      "RTO_OFD",
      "Partial_Delivered",
      "Cancellation Requested",
      "PICKUP SCHEDULED",
      "Out For Pickup",
      "Shipment Booked",
      "BAGGED AT HUB",
      "",
    ]) {
      expect(courierStatusFamily(label)).toBeNull()
    }
  })
})

describe("courierEventTime", () => {
  const received = new Date("2026-10-08T09:00:00.000Z")

  it("reads Shiprocket's day-first timestamp as India Standard Time", () => {
    expect(courierEventTime("07 10 2026 14:05:09", received).toISOString()).toBe(
      "2026-10-07T08:35:09.000Z"
    )
  })

  it("reads the year-first form its scans use the same way", () => {
    expect(courierEventTime("2026-10-07 14:05:09", received).toISOString()).toBe(
      "2026-10-07T08:35:09.000Z"
    )
  })

  it("takes the time the event arrived when the timestamp is missing or unreadable", () => {
    for (const timestamp of [null, "", "yesterday", "31 02 2026 10:00:00", "07 13 2026 10:00:00"]) {
      expect(courierEventTime(timestamp, received)).toEqual(received)
    }
  })
})

describe("planTrackingEvent", () => {
  const at = new Date("2026-10-07T08:35:09.000Z")
  const earlier = new Date("2026-10-07T06:00:00.000Z")
  const later = new Date("2026-10-07T10:00:00.000Z")

  const shipment = (more: Partial<TrackedShipment> = {}): TrackedShipment => ({
    stage: "label_ready",
    last_status_label: null,
    last_status_at: null,
    ...more,
  })
  const fulfilment = (more: Partial<TrackedFulfilment> = {}): TrackedFulfilment => ({
    shipped_at: null,
    delivered_at: null,
    ...more,
  })
  const event = (label: string, when = at) => ({ label, at: when })

  it("ignores a label that repeats the shipment's last status, in any spelling", () => {
    expect(
      planTrackingEvent(
        shipment({ last_status_label: "IN TRANSIT", last_status_at: earlier }),
        fulfilment({ shipped_at: earlier }),
        event("In Transit")
      )
    ).toEqual({ kind: "repeat" })
  })

  it("takes no scan for a repeat that the fulfilment has nothing of: its status was saved, and what it moved undone", () => {
    const said = (label: string) => shipment({ last_status_label: label, last_status_at: earlier })
    const shipped = fulfilment({ shipped_at: earlier })
    expect(planTrackingEvent(said("PICKED UP"), fulfilment(), event("PICKED UP"))).toMatchObject({
      action: "ship",
    })
    expect(planTrackingEvent(said("DELIVERED"), shipped, event("Delivered"))).toMatchObject({
      ...{ action: "deliver", confirm: "delivered" },
    })
    const repeat = { kind: "repeat" }
    const delivered = fulfilment({ shipped_at: earlier, delivered_at: earlier })
    expect(planTrackingEvent(said("PICKED UP"), shipped, event("PICKED UP"))).toEqual(repeat)
    expect(planTrackingEvent(said("DELIVERED"), delivered, event("DELIVERED"))).toEqual(repeat)
    expect(planTrackingEvent(said("SHIPPED"), delivered, event("SHIPPED"))).toEqual(repeat)
    expect(planTrackingEvent(said("DELIVERED"), null, event("DELIVERED"))).toEqual(repeat)
  })

  it("ships a picked-up parcel once: the fulfilment that is already shipped or delivered is left alone", () => {
    expect(planTrackingEvent(shipment(), fulfilment(), event("PICKED UP"))).toEqual({
      kind: "apply",
      action: "ship",
      confirm: null,
      stage: null,
      record: true,
    })
    expect(
      planTrackingEvent(
        shipment({ last_status_label: "PICKED UP", last_status_at: earlier }),
        fulfilment({ shipped_at: earlier }),
        event("SHIPPED")
      )
    ).toEqual({ kind: "apply", action: null, confirm: null, stage: null, record: true })
    expect(
      planTrackingEvent(shipment(), fulfilment({ delivered_at: earlier }), event("SHIPPED"))
    ).toMatchObject({ kind: "apply", action: null })
  })

  it("delivers only after the tracking API confirms it, and only once", () => {
    expect(
      planTrackingEvent(shipment(), fulfilment({ shipped_at: earlier }), event("DELIVERED"))
    ).toEqual({
      kind: "apply",
      action: "deliver",
      confirm: "delivered",
      stage: null,
      record: true,
    })
    expect(
      planTrackingEvent(
        shipment(),
        fulfilment({ shipped_at: earlier, delivered_at: earlier }),
        event("DELIVERED")
      )
    ).toEqual({ kind: "apply", action: null, confirm: null, stage: null, record: true })
  })

  it("asks for a live fulfilment before a shipped or delivered label can move anything", () => {
    expect(planTrackingEvent(shipment(), null, event("PICKED UP"))).toEqual({
      kind: "unfulfilled",
    })
    expect(planTrackingEvent(shipment(), null, event("DELIVERED"))).toEqual({
      kind: "unfulfilled",
    })
  })

  it("returns a parcel to origin once tracking confirms it, without touching the fulfilment", () => {
    expect(
      planTrackingEvent(shipment(), fulfilment({ shipped_at: earlier }), event("RTO DELIVERED"))
    ).toEqual({
      kind: "apply",
      action: null,
      confirm: "rto_delivered",
      stage: "rto",
      record: true,
    })
    expect(planTrackingEvent(shipment({ stage: "rto" }), null, event("RTO_DELIVERED"))).toEqual({
      kind: "apply",
      action: null,
      confirm: null,
      stage: null,
      record: true,
    })
  })

  // The store's own case (ADR 0192): the first scan was wrong, or this one is.
  it("says so when a parcel comes back to origin that a scan had delivered, once", () => {
    const delivered = fulfilment({ shipped_at: earlier, delivered_at: earlier })
    expect(planTrackingEvent(shipment(), delivered, event("RTO DELIVERED"))).toMatchObject({
      ...{ action: null, confirm: "rto_delivered", stage: "rto", undelivered: true },
    })
    const known = shipment({ stage: "rto" })
    expect(planTrackingEvent(known, delivered, event("RTO DELIVERED"))).not.toHaveProperty(
      "undelivered"
    )
  })

  it("marks the stage of a shipment cancelled before its fulfilment, and only shows the label beside a live one", () => {
    expect(planTrackingEvent(shipment({ stage: "awb_assigned" }), null, event("CANCELED"))).toEqual(
      { kind: "apply", action: null, confirm: null, stage: "cancelled", record: true }
    )
    expect(
      planTrackingEvent(shipment({ stage: "cancelled" }), null, event("Cancelled"))
    ).toMatchObject({ kind: "apply", stage: null })
    // A live fulfilment records its own cancellation: the operator cancels it in Admin.
    expect(
      planTrackingEvent(shipment(), fulfilment({ shipped_at: earlier }), event("CANCELED"))
    ).toEqual({ kind: "apply", action: null, confirm: null, stage: null, record: true })
  })

  it("stores every other label as the last status and does nothing else", () => {
    expect(planTrackingEvent(shipment(), null, event("BAGGED AT HUB"))).toEqual({
      kind: "apply",
      action: null,
      confirm: null,
      stage: null,
      record: true,
    })
  })

  it("never moves the last status back in time, though an older event still moves the fulfilment", () => {
    expect(
      planTrackingEvent(
        shipment({ last_status_label: "IN TRANSIT", last_status_at: later }),
        fulfilment(),
        event("PICKED UP")
      )
    ).toEqual({ kind: "apply", action: "ship", confirm: null, stage: null, record: false })
    expect(
      planTrackingEvent(
        shipment({ last_status_label: "PICKED UP", last_status_at: at }),
        fulfilment({ shipped_at: at }),
        event("SHIPPED", at)
      )
    ).toMatchObject({ record: true })
  })
})

// The store's own (ADR 0206): a parcel that the courier couldn't deliver. Shiprocket's documents write
// one status in several ways: in the webhook, in its shipments, and in the tracking read.
describe("a parcel's way back", () => {
  const at = new Date("2026-10-09T08:35:09.000Z")
  const before = new Date("2026-10-08T08:35:09.000Z")
  const after = new Date("2026-10-10T08:35:09.000Z")
  const row = (more: Partial<ReturnFacts> = {}): ReturnFacts => ({
    ...{ stage: "label_ready", last_status_label: "IN TRANSIT", last_status_at: before },
    returning_at: null,
    ...more,
  })
  const undelivered = { shipped_at: before, delivered_at: null }

  it("starts at each label that Shiprocket documents for it, however it is written", () => {
    for (const label of [
      ...["RTO INITIATED", "RTO Initiated"],
      ...["RTO IN TRANSIT", "RTO_IN_TRANSIT", "RTO In-Transit", "RTO IN INTRANSIT"],
      ...["RTO NDR", "RTO_NDR", "RTO OFD", "RTO_OFD"],
      ...["REACHED_BACK_AT_SELLER_CITY", "Reached Back At The Seller City"],
      ...["RTO DELIVERED", "RTO Delivered", "RTO ACKNOWLEDGED", "RTO Acknowledged"],
    ]) {
      expect(returningAtAfter(row(), undelivered, { label, at })).toEqual(at)
    }
  })

  it("starts at no other label, whatever word is in it", () => {
    for (const label of [
      ...["RTO REQUESTED", "RTO LOCK", "RTO", "RETURNED TO WAREHOUSE", "Return Initiated"],
      ...["UNDELIVERED", "OUT FOR DELIVERY", "LOST", "UNTRACEABLE", "CANCELLATION REQUESTED", ""],
    ]) {
      expect(returningAtAfter(row(), undelivered, { label, at })).toBeNull()
    }
  })

  it("keeps the time of its first scan through the later ones, and takes one that comes late", () => {
    const known = row({ returning_at: before })
    for (const label of ["RTO OFD", "IN TRANSIT", "RTO DELIVERED"]) {
      expect(returningAtAfter(known, undelivered, { label, at })).toBeNull()
    }
    // The courier's next scan was heard first.
    const late = row({ last_status_label: "IN TRANSIT", last_status_at: after })
    expect(returningAtAfter(late, undelivered, { label: "RTO INITIATED", at })).toEqual(at)
  })

  it("keeps the time of a label from before the store kept one, as the next scan takes its place", () => {
    const old = row({ last_status_label: "RTO_OFD" })
    expect(wayBackOf(old, undelivered)).toBe("returning")
    expect(returningAtAfter(old, undelivered, { label: "IN TRANSIT", at })).toEqual(before)
    expect(returningAtAfter(old, undelivered, { label: "RTO INITIATED", at })).toEqual(before)
  })

  it("is over once the parcel was delivered after all, and starts anew when it then comes back", () => {
    const turned = row({ returning_at: before })
    const delivered = { shipped_at: before, delivered_at: at }
    expect(wayBackOf(turned, undelivered)).toBe("returning")
    expect(wayBackOf(turned, delivered)).toBeNull()
    expect(returningAtAfter(turned, delivered, { label: "RTO OFD", at: after })).toEqual(after)
    expect(wayBackOf(row({ returning_at: after }), delivered)).toBe("returning")
    expect(wayBackOf(row({ stage: "rto" }), delivered)).toBe("returned")
    expect(wayBackOf(row(), undelivered)).toBeNull()
  })

  it("ends in the warehouse at the seller's word that the parcel is in, as at the courier's", () => {
    expect(courierStatusFamily("RTO Acknowledged")).toBe("rto_delivered")
  })
})
