import ShiprocketProviderService from "../service"

// The old store's service.unit.spec.ts. Its two price cases pinned a provider that worked the fee
// out from the business record; this store's fee is Medusa's own prices on the option (ADR 0007),
// so they became one case that the provider calculates no price.
const service = new ShiprocketProviderService()

describe("ShiprocketProviderService", () => {
  it("is the shiprocket provider with the one standard option", async () => {
    expect(ShiprocketProviderService.identifier).toBe("shiprocket")
    expect(await service.getFulfillmentOptions()).toEqual([
      { id: "standard", name: "Standard delivery" },
    ])
    expect(await service.validateOption({ id: "standard" })).toBe(true)
    expect(await service.validateOption({ id: "return_pickup" })).toBe(false)
  })

  it("keeps the shipping method's data as it is", async () => {
    expect(await service.validateFulfillmentData({ id: "standard" }, { note: "gate 2" })).toEqual({
      note: "gate 2",
    })
  })

  it("calculates no price: Standard delivery's prices are Medusa's own, on the option", async () => {
    expect(await service.canCalculate()).toBe(false)
    await expect(service.calculatePrice({}, {}, {} as never)).rejects.toThrow()
  })
})

// The provider's part of Create shipment (ADR 0141): Medusa creates the fulfilment only after
// `prepareShipmentWorkflow` has booked the courier, so `createFulfillment` returns what the shipment
// row stored, passed in the workflow's additional data, as the fulfilment's data and its one label;
// `cancelFulfillment` cancels Shiprocket's order. The courier client is a stub here; the HTTP path
// is proved by integration-tests/http/shipment.spec.ts.
describe("ShiprocketProviderService shipments", () => {
  const booked = {
    sr_order_ref: "AK-1042",
    sr_order_id: "16161616",
    sr_shipment_id: "15151515",
    awb: "321055706540",
    tracking_url: "https://shiprocket.co/tracking/321055706540",
    label_url: "https://labels.example/15151515.pdf",
  }

  function withCourier() {
    const cancelled: string[] = []
    class StubbedCourier extends ShiprocketProviderService {
      protected courier() {
        return {
          cancelOrder: async (orderId: string) => {
            cancelled.push(orderId)
          },
        }
      }
    }
    return { provider: new StubbedCourier(), cancelled }
  }

  it("creates the fulfilment from the booked shipment: its ids and AWB as data, and its one label", async () => {
    const result = await service.createFulfillment(
      { id: "standard" },
      [],
      undefined,
      {},
      {
        shipment: booked,
      }
    )
    expect(result).toEqual({
      data: {
        id: "standard",
        sr_order_ref: "AK-1042",
        sr_order_id: "16161616",
        sr_shipment_id: "15151515",
        awb: "321055706540",
      },
      labels: [
        {
          tracking_number: "321055706540",
          tracking_url: "https://shiprocket.co/tracking/321055706540",
          label_url: "https://labels.example/15151515.pdf",
        },
      ],
    })
  })

  it("refuses a fulfilment that Create shipment did not book, such as Admin's own Create fulfillment", async () => {
    await expect(service.createFulfillment({}, [], undefined, {})).rejects.toThrow(
      /Create shipment/
    )
    await expect(
      service.createFulfillment({}, [], undefined, {}, { shipment: { ...booked, awb: "" } })
    ).rejects.toThrow(/Create shipment/)
  })

  it("refuses a booked shipment whose label or tracking page isn't a web address, and returns no label", async () => {
    const refused = (shipment: object) =>
      service.createFulfillment({}, [], undefined, {}, { shipment: { ...booked, ...shipment } })

    await expect(refused({ label_url: "javascript:alert(1)" })).rejects.toThrow(
      /label or tracking page is not a web address/
    )
    await expect(refused({ tracking_url: "data:text/html,hi" })).rejects.toThrow(
      /label or tracking page is not a web address/
    )
  })

  it("cancels Shiprocket's order when the operator cancels the fulfilment", async () => {
    const { provider, cancelled } = withCourier()
    expect(await provider.cancelFulfillment({ ...booked, id: "standard" })).toEqual({})
    expect(cancelled).toEqual(["16161616"])
  })

  it("refuses to cancel a fulfilment that names no Shiprocket order", async () => {
    const { provider, cancelled } = withCourier()
    await expect(provider.cancelFulfillment({ id: "standard" })).rejects.toThrow(/Shiprocket order/)
    expect(cancelled).toEqual([])
  })
})
