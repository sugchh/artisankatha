import { describe, expect, it } from "vitest"

import { CourierEventBody } from "./courier-events"

describe("CourierEventBody", () => {
  it("reads the AWB, the current status and its time off Shiprocket's webhook body", () => {
    expect(
      CourierEventBody.parse({
        awb: "19041424751540",
        courier_name: "Delhivery Surface",
        current_status: "IN TRANSIT",
        current_status_id: 20,
        shipment_status: "IN TRANSIT",
        shipment_status_id: 18,
        current_timestamp: "23 05 2023 11:43:52",
        sr_order_id: 348456385,
        scans: [],
      })
    ).toEqual({ awb: "19041424751540", label: "IN TRANSIT", timestamp: "23 05 2023 11:43:52" })
  })

  it("takes an AWB sent as a number, and the shipment's status when no current one is named", () => {
    expect(
      CourierEventBody.parse({ awb: 321055706540, current_status: " ", shipment_status: "SHIPPED" })
    ).toEqual({ awb: "321055706540", label: "SHIPPED", timestamp: null })
  })

  it("reads what is missing or off its shape as none, so the route can still answer 200", () => {
    expect(CourierEventBody.parse({})).toEqual({ awb: null, label: null, timestamp: null })
    expect(
      CourierEventBody.parse({
        awb: { id: 1 },
        current_status: ["SHIPPED"],
        current_timestamp: NaN,
      })
    ).toEqual({ awb: null, label: null, timestamp: null })
    expect(CourierEventBody.safeParse("SHIPPED").success).toBe(false)
  })
})
