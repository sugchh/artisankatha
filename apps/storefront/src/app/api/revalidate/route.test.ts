import { beforeEach, describe, expect, it, vi } from "vitest"

// The old repo's test of this route, with the store's secret in each request, and a case for a
// caller without it (ADR 0050).

const { revalidateTag, SECRET } = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  SECRET: "test-revalidate-secret-0123456789abcdef",
}))
vi.mock("next/cache", () => ({ revalidateTag }))
vi.mock("@/lib/env", () => ({ serverEnv: () => ({ revalidateSecret: SECRET }) }))

import { POST } from "./route"

function post(body: unknown, authorization: string | null = `Bearer ${SECRET}`) {
  const headers = new Headers({ "content-type": "application/json" })
  if (authorization !== null) headers.set("authorization", authorization)
  return POST(
    new Request("http://storefront:3000/api/revalidate", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  )
}

describe("POST /api/revalidate", () => {
  beforeEach(() => {
    revalidateTag.mockReset()
  })

  it("expires every tag the backend names, so the next request reads afresh", async () => {
    const response = await post({ tags: ["catalog", "settings", "about"] })

    expect(response.status).toBe(204)
    expect(revalidateTag.mock.calls).toEqual([
      ["catalog", { expire: 0 }],
      ["settings", { expire: 0 }],
      ["about", { expire: 0 }],
    ])
  })

  it("refuses a body that is not a list of the storefront's tags, and expires nothing", async () => {
    for (const body of [
      "not json",
      {},
      { tags: [] },
      { tags: "catalog" },
      { tags: ["catalog", "products"] },
    ]) {
      const response = await post(body)
      expect(response.status, JSON.stringify(body)).toBe(400)
    }
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it("refuses a caller without the store's secret before it reads the body", async () => {
    for (const authorization of [
      null,
      "",
      SECRET,
      `Bearer ${SECRET}x`,
      `Bearer ${SECRET.slice(1)}`,
    ]) {
      const response = await post({ tags: ["catalog"] }, authorization)
      expect(response.status, String(authorization)).toBe(401)
    }
    expect((await post("not json", "Bearer wrong")).status).toBe(401)
    expect(revalidateTag).not.toHaveBeenCalled()
  })
})
