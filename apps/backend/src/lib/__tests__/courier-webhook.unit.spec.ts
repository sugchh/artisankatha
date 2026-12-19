import {
  getHttpResponseFromError,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { config } from "../../config/env"
import { requireCourierToken } from "../courier-webhook"

// The store's own cases: the old store has none for the token check. The middleware checks
// against the running config, whose token is the made-up one integration-tests/setup.js sets.

type Check = typeof requireCourierToken

/** What the check does with a request: nothing when it lets it through, else what it threw. */
function runCheck(headers: Record<string, unknown>, check: Check = requireCourierToken): unknown {
  const next = jest.fn()
  try {
    check({ headers } as unknown as MedusaRequest, {} as MedusaResponse, next as MedusaNextFunction)
  } catch (error) {
    expect(next).not.toHaveBeenCalled()
    return error
  }
  expect(next).toHaveBeenCalledWith()
  return undefined
}

/**
 * A refusal that Medusa's error handler answers with 401. A fresh copy of the module makes its
 * error from a fresh copy of Medusa's class, so the check reads Medusa's own mark.
 */
function expectRefused(error: unknown) {
  expect(MedusaError.isMedusaError(error as Error)).toBe(true)
  expect((error as MedusaError).type).toBe(MedusaError.Types.UNAUTHORIZED)
  expect(getHttpResponseFromError(error as MedusaError).statusCode).toBe(401)
}

function webhookToken(): string {
  if (config.phase !== "run" || !config.shiprocket) {
    throw new Error("integration-tests/setup.js gives the tests Shiprocket's settings")
  }
  return config.shiprocket.webhookToken
}

describe("requireCourierToken", () => {
  it("lets an event through that carries the webhook's token in x-api-key", () => {
    expect(runCheck({ "x-api-key": webhookToken() })).toBeUndefined()
  })

  it("refuses an event with no token, another token, a token of another length or several, with 401", () => {
    const token = webhookToken()
    for (const headers of [
      {},
      { "x-api-key": "" },
      { "x-api-key": `${token.slice(0, -1)}${token.endsWith("x") ? "y" : "x"}` },
      { "x-api-key": `${token}0` },
      { "x-api-key": token.slice(0, 8) },
      { "x-api-key": [token, token] },
      { authorization: `Bearer ${token}` },
    ]) {
      expectRefused(runCheck(headers))
    }
  })

  it("refuses every event while the store has no Shiprocket settings", async () => {
    const token = webhookToken()
    const names = ["SHIPROCKET_EMAIL", "SHIPROCKET_PASSWORD", "SHIPROCKET_WEBHOOK_TOKEN"] as const
    const before = names.map((name) => process.env[name])
    for (const name of names) delete process.env[name]
    try {
      await jest.isolateModulesAsync(async () => {
        // A fresh copy reads the settings again, as the backend reads them at start, without
        // Medusa's loadEnv: it reads the developer's own .env, which may hold Shiprocket's.
        jest.doMock("@medusajs/framework/utils", () => ({
          ...jest.requireActual("@medusajs/framework/utils"),
          loadEnv: () => undefined,
        }))
        const fresh = require("../courier-webhook") as { requireCourierToken: Check }
        const { config: freshConfig } = require("../../config/env") as { config: typeof config }

        expect(freshConfig.phase === "run" && freshConfig.shiprocket).toBeUndefined()
        expectRefused(runCheck({ "x-api-key": token }, fresh.requireCourierToken))
        expectRefused(runCheck({ "x-api-key": "" }, fresh.requireCourierToken))
      })
    } finally {
      names.forEach((name, at) => {
        process.env[name] = before[at]
      })
    }
  })
})
