import {
  courierEventTime,
  courierStatusFamily,
  planTrackingEvent,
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
