import { describe, expect, it } from "vitest"

import { CourierEventOrder } from "./courier-events"

describe("CourierEventOrder", () => {
  it("reads Shiprocket's id of the order and the store's reference off the webhook body, each as text or as none", () => {
    // The sample body of https://apidocs.shiprocket.in/guides/webhooks.md sends the first as a number.
    const body = { awb: "SRBC0763219581", order_id: "AK-1042", sr_order_id: 1569076321 }
    expect(CourierEventOrder.parse(body)).toEqual({
      sr_order_id: "1569076321",
      reference: "AK-1042",
    })
    expect(CourierEventOrder.parse({ awb: "123456" })).toEqual({
      sr_order_id: null,
      reference: null,
    })
  })
})
