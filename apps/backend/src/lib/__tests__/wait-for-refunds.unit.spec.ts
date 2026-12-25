import { IncomingMessage, ServerResponse } from "node:http"
import { Socket } from "node:net"

import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { typedIntoReceives, waitingForRefunds } from "../wait-for-refunds"

// How long an edit holds the lock of its order's refunds (ADR 0191). A lock is renewed for as long as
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

it("is how every route of Medusa's that opens a change of an order begins, and the confirm of an edit and of a receive, under the lock of that order", async () => {
  const asked: [route: string, lock: string][] = []
  const parts: Record<string, unknown> = {
    [Modules.LOCKING]: { execute: async (key: string) => void asked.push([matcher, key]) },
    // A return names its order, and Admin receives it by its own id.
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }: { entity: string; filters: { id: string } }) => ({
        data:
          entity === "return" && filters.id === "of_url" ? [{ order_id: "order_returned" }] : [],
      }),
    },
  }
  let matcher = ""
  for (const route of waitingForRefunds) {
    matcher = String(route.matcher)
    expect(route.method).toEqual(["POST"])
    const req = {
      scope: { resolve: (name: string) => parts[name] },
      body: { order_id: "order_of_body" },
      params: { id: "of_url" },
    } as unknown as MedusaRequest
    await route.middlewares![0]!(req, {} as MedusaResponse, jest.fn())
  }
  expect(asked).toEqual([
    ["/admin/order-edits", "order-refunds:order_of_body"],
    ["/admin/order-edits/:id/confirm", "order-refunds:of_url"],
    ["/admin/returns", "order-refunds:order_of_body"],
    ["/admin/returns/:id/receive", "order-refunds:order_returned"],
    ["/admin/returns/:id/receive/confirm", "order-refunds:order_returned"],
    ["/admin/claims", "order-refunds:order_of_body"],
    ["/admin/exchanges", "order-refunds:order_of_body"],
    ["/admin/orders/:id/transfer", "order-refunds:of_url"],
  ])
})

it("is how a piece is typed into a receive too, a whole one or a damaged one, under the lock of the return's order", async () => {
  const asked: string[] = []
  const parts: Record<string, unknown> = {
    [Modules.LOCKING]: { execute: async (key: string) => void asked.push(key) },
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ filters }: { filters: { id: string } }) => ({
        data: filters.id === "return_1" ? [{ order_id: "order_1" }] : [],
      }),
    },
  }
  const scope = { resolve: (name: string) => parts[name] }
  const req = { scope, params: { id: "return_1" } } as unknown as MedusaRequest
  for (const { method, middlewares } of typedIntoReceives) {
    expect(method).toEqual(["POST"])
    await middlewares![0]!(req, {} as MedusaResponse, jest.fn())
  }
  expect(typedIntoReceives.map(({ matcher }) => matcher)).toEqual([
    "/admin/returns/:id/receive-items",
    "/admin/returns/:id/dismiss-items",
  ])
  expect(asked).toEqual(["order-refunds:order_1", "order-refunds:order_1"])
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
