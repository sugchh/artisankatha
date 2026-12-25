import * as standIn from "../../jobs/reconcile-payment-attempts"

// The reconciler's schedule (ADR 0138). setup.js stands in for the job in every suite, so the real file
// is read past it: a booted backend of the tests has the stand-in's schedule, and would hold only that.
const real = jest.requireActual<typeof import("../../jobs/reconcile-payment-attempts")>(
  "../../jobs/reconcile-payment-attempts"
)

it("runs every two minutes, past the seconds in which Razorpay turns calls away, and only a stand-in of its name does in the tests", async () => {
  expect(real.config).toEqual({
    ...{ name: "reconcile-payment-attempts", schedule: "40 */2 * * * *" },
  })
  expect(standIn.config).toEqual(real.config)
  // With nothing in the container, the real job would throw.
  await expect(standIn.default({} as never)).resolves.toBeUndefined()
})
