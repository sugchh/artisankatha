import { revalidateStorefront } from "../storefront-revalidate"

// The seam is the network (04 F.9): `fetch` is a fake that records each
// request and answers as it is told. The subscriber reaches the storefront
// through this helper; the HTTP path from Admin to the storefront is proved by
// integration-tests/http/storefront-revalidate.spec.ts. Each request carries
// the store's secret, which the storefront's route asks for (ADR 0050).

const BASE_URL = "http://storefront:3000"
const SECRET = "a-stand-in-for-the-revalidate-secret"

function fakeFetch(answer: (init: RequestInit) => Promise<Response>) {
  const requests: { url: string; init: RequestInit }[] = []
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(input), init: init ?? {} })
    return answer(init ?? {})
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

function recordingLogger() {
  const warnings: string[] = []
  return { logger: { warn: (message: string) => void warnings.push(message) }, warnings }
}

describe("revalidateStorefront", () => {
  it("posts the tags to the storefront's private revalidation route", async () => {
    const { fetch, requests } = fakeFetch(async () => new Response(null, { status: 204 }))
    const { logger, warnings } = recordingLogger()

    const done = await revalidateStorefront(["catalog"], {
      baseUrl: BASE_URL,
      secret: SECRET,
      fetch,
      logger,
    })

    expect(done).toBe(true)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe("http://storefront:3000/api/revalidate")
    expect(requests[0]!.init.method).toBe("POST")
    expect(new Headers(requests[0]!.init.headers).get("content-type")).toBe("application/json")
    expect(new Headers(requests[0]!.init.headers).get("authorization")).toBe(`Bearer ${SECRET}`)
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({ tags: ["catalog"] })
    expect(warnings).toEqual([])
  })

  it("warns with a fixed label and answers false when the storefront refuses, never throwing", async () => {
    const { fetch } = fakeFetch(async () => new Response("", { status: 500 }))
    const { logger, warnings } = recordingLogger()

    const done = await revalidateStorefront(["settings"], {
      baseUrl: BASE_URL,
      secret: SECRET,
      fetch,
      logger,
    })

    expect(done).toBe(false)
    expect(warnings).toEqual(["storefront revalidate settings failed 500"])
  })

  it("warns and answers false when the storefront cannot be reached", async () => {
    const { fetch } = fakeFetch(async () => {
      throw new TypeError("fetch failed")
    })
    const { logger, warnings } = recordingLogger()

    const done = await revalidateStorefront(["catalog"], {
      baseUrl: BASE_URL,
      secret: SECRET,
      fetch,
      logger,
    })

    expect(done).toBe(false)
    expect(warnings).toEqual(["storefront revalidate catalog failed network"])
  })

  it("gives up on a storefront that does not answer within the timeout", async () => {
    const { fetch } = fakeFetch(
      (init) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason))
        })
    )
    const { logger, warnings } = recordingLogger()

    const done = await revalidateStorefront(["catalog"], {
      baseUrl: BASE_URL,
      secret: SECRET,
      fetch,
      logger,
      timeoutMs: 20,
    })

    expect(done).toBe(false)
    expect(warnings).toEqual(["storefront revalidate catalog failed network"])
  })
})
