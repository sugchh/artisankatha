import { IncomingMessage, ServerResponse } from "node:http"
import { Socket } from "node:net"

import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"

import { waitingForRefunds } from "../wait-for-refunds"

// How long an edit holds the lock of its order's refunds (ADR 0170). A lock is renewed for as long as
// its work goes on, so one that waited for an answer nobody would give was held until the next restart.

afterEach(() => void jest.useRealTimers())

/** An edit opened in Admin: Medusa's own route behind the wait, a lock that is free, and its browser. */
function edit() {
  let held = false
  const locking = {
    execute: async (_key: string, job: () => Promise<unknown>) => {
      held = true
      return job().finally(() => (held = false))
    },
  }
  const scope = { resolve: (name: string) => ({ [Modules.LOCKING]: locking })[name] }
  const req = { scope, body: { order_id: "order_1" }, params: {} } as unknown as MedusaRequest
  const res = new ServerResponse(new IncomingMessage(new Socket())) as unknown as MedusaResponse
  const opened = jest.fn() as jest.MockedFunction<MedusaNextFunction>
  const [route] = waitingForRefunds.filter(({ matcher }) => matcher === "/admin/order-edits")
  const [wait] = route!.middlewares!
  const pressed = Promise.resolve(wait!(req, res, opened))
  return { res, opened, pressed, isHeld: () => held }
}
const aMoment = () => new Promise((done) => setImmediate(done))

it("holds the lock until Medusa has answered, whether the browser is still there or not", async () => {
  const { res, opened, pressed, isHeld } = edit()
  await aMoment()
  expect(opened).toHaveBeenCalledWith()
  expect(isHeld()).toBe(true)

  res.destroy()
  await aMoment()
  expect(isHeld()).toBe(true)
  res.end()
  await pressed
  expect(isHeld()).toBe(false)
})

it("opens nothing for a browser that had gone by the time the lock was free, and lets go of it", async () => {
  const { res, opened, pressed, isHeld } = edit()
  res.destroy()
  await pressed
  expect(opened).not.toHaveBeenCalled()
  expect(isHeld()).toBe(false)
})

it("lets go after a minute of an answer that never comes", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate"] })
  const { opened, pressed, isHeld } = edit()
  await aMoment()
  expect(opened).toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(59_000)
  expect(isHeld()).toBe(true)
  await jest.advanceTimersByTimeAsync(1_000)
  await pressed
  expect(isHeld()).toBe(false)
})
