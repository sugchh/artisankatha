import { orderIdOf } from "../finish-capture"

// The operator names one order by its id, as Sentry's report and Admin's address have it. Anything
// else is refused with how to run the script, before the store is read.

describe("orderIdOf", () => {
  it("takes one order's id", () => {
    expect(orderIdOf(["order_01MAFDCG5HHB1JJZBPDB4XR3KC"])).toBe("order_01MAFDCG5HHB1JJZBPDB4XR3KC")
  })

  it("refuses no id, a second word, an order's number or another record's id, and says how to run it", () => {
    for (const given of [
      [],
      ["order_01K", "order_02K"],
      ["1042"],
      ["AK-1042"],
      ["pay_01K"],
      ["order_"],
      ["--order", "order_01K"],
    ]) {
      expect(() => orderIdOf(given)).toThrow(
        /finish-capture takes one order's id, such as order_01K…: npx medusa exec \.\/src\/scripts\/finish-capture\.ts <order id>/
      )
    }
  })
})
