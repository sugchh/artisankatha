import Medusa from "@medusajs/js-sdk"
import { MutationObserver, QueryClient, onlineManager } from "@tanstack/react-query"

import { OFFLINE_MESSAGE, adminMutation, reasonOf } from "../mutation"

// The old store's test, whole. Every custom Admin action's mutation (ADR 0113), run as the
// dashboard runs it: on a mounted QueryClient, which React Query's online manager tells when the
// connection goes and comes back. A press with no connection fails at once with the one offline
// message and sends nothing, then or later.

describe("a custom Admin action", () => {
  let client: QueryClient

  beforeEach(() => {
    onlineManager.setOnline(true)
    client = new QueryClient()
    client.mount()
  })

  afterEach(() => {
    client.unmount()
    onlineManager.setOnline(true)
  })

  const press = <TVariables>(
    send: (variables: TVariables) => Promise<unknown>,
    variables: TVariables
  ) => {
    const observer = new MutationObserver(client, adminMutation({ mutationFn: send }))
    return { observer, pressed: observer.mutate(variables) }
  }

  it("fails at once with the offline message when pressed with no connection, sending nothing", async () => {
    onlineManager.setOnline(false)
    const send = jest.fn(async (_body: { weight_g: number }) => "booked")

    const { observer, pressed } = press(send, { weight_g: 450 })

    await expect(pressed).rejects.toThrow(OFFLINE_MESSAGE)
    expect(send).not.toHaveBeenCalled()
    expect(observer.getCurrentResult()).toMatchObject({ status: "error", isPaused: false })
    expect(observer.getCurrentResult().error?.message).toBe(
      "You're offline, so nothing was sent. Try again once you're back online."
    )
  })

  it("is never sent when the connection comes back", async () => {
    onlineManager.setOnline(false)
    const send = jest.fn(async (_body: { weight_g: number }) => "booked")
    const { pressed } = press(send, { weight_g: 450 })
    await pressed.catch(() => undefined)

    onlineManager.setOnline(true)
    await client.resumePausedMutations()

    expect(send).not.toHaveBeenCalled()
    expect(client.getMutationCache().getAll()).toEqual([
      expect.objectContaining({ state: expect.objectContaining({ isPaused: false }) }),
    ])
  })

  it("sends what was pressed while online and answers the route's answer", async () => {
    const send = jest.fn(async (body: { weight_g: number }) => `booked at ${body.weight_g} g`)

    const { pressed } = press(send, { weight_g: 450 })

    await expect(pressed).resolves.toBe("booked at 450 g")
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ weight_g: 450 })
  })

  it("fails with the route's own refusal, sent once", async () => {
    const send = jest.fn(async () => {
      throw new Error("Confirm the order with the buyer by phone, then tick Confirmed by phone")
    })

    const { observer, pressed } = press(send, undefined)

    await expect(pressed).rejects.toThrow(
      "Confirm the order with the buyer by phone, then tick Confirmed by phone"
    )
    expect(send).toHaveBeenCalledTimes(1)
    expect(observer.getCurrentResult().status).toBe("error")
  })
})

// The errors are the SDK's own, from an answer such as the backend, Caddy or a lost connection
// gives. Over HTTP/2, as on the live store, an answer has no status text.
describe("why an Admin action failed", () => {
  const OTHERWISE = "The page didn't save."
  const reasonFor = async (answer: () => Promise<Response>) => {
    const spy = jest.spyOn(globalThis, "fetch").mockImplementation(answer)
    const { client } = new Medusa({ baseUrl: "http://localhost:9000", auth: { type: "session" } })
    try {
      const error = await client.fetch("/admin/pages/about", { method: "POST" }).then(
        () => new Error("it went through"),
        (error: Error) => error
      )
      return reasonOf(error, OTHERWISE)
    } finally {
      spy.mockRestore()
    }
  }

  it("is the route's own sentence", async () => {
    const message = "Greeting is empty."
    for (const statusText of ["Bad Request", ""]) {
      expect(
        await reasonFor(async () => Response.json({ message }, { status: 400, statusText }))
      ).toBe(message)
    }
  })

  // Medusa's own answer once the operator's session is over, on this machine and on the live store.
  it("is that the sign-in has ended, and what to do, when Medusa doesn't know the operator", async () => {
    for (const statusText of ["Unauthorized", ""]) {
      expect(
        await reasonFor(async () =>
          Response.json({ message: "Unauthorized" }, { status: 401, statusText })
        )
      ).toBe("Your sign-in to Admin has ended. Sign in again in another tab, then try again here.")
    }
  })

  it("is the action's own when the answer says nothing the operator can read", async () => {
    for (const answer of [
      new Response("", { status: 502, statusText: "" }),
      new Response("<h1>Bad gateway</h1>", { status: 502, statusText: "Bad Gateway" }),
      new Response("<h1>Sign in</h1>", { status: 200 }),
    ]) {
      expect(await reasonFor(async () => answer)).toBe(OTHERWISE)
    }
  })

  it("is the action's own when no answer came, and the offline message when nothing was sent", async () => {
    const lost = () => Promise.reject(new TypeError("Failed to fetch"))
    expect(await reasonFor(lost)).toBe(OTHERWISE)
    expect(reasonOf(new Error(OFFLINE_MESSAGE), OTHERWISE)).toBe(OFFLINE_MESSAGE)
  })
})
