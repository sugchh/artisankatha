import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { sendPasswordLink } from "../password"
import { passwordIdentityOf } from "../password-identity"
import { captureError } from "../sentry"

// The store's own (ADR 0150): the shopper is told that a link is on its way whatever happens, so a
// link that didn't go out is the operator's to hear of. SES is the tests' address where nothing
// answers (setup.js).

jest.mock("../password-identity", () => ({
  ...jest.requireActual("../password-identity"),
  passwordIdentityOf: jest.fn(),
}))
jest.mock("../sentry", () => ({ captureError: jest.fn() }))

it("reports a password link that SES didn't take, by its template alone, and answers the same", async () => {
  jest
    .mocked(passwordIdentityOf)
    .mockResolvedValue({ customer_id: "cus_01", user_id: undefined } as never)
  const warnings: string[] = []
  const parts: Record<string, unknown> = {
    [Modules.AUTH]: { createPasswordResetToken: async () => ({ jti: "jti_01" }) },
    [Modules.LOCKING]: { execute: (_key: string, job: () => Promise<unknown>) => job() },
    [ContainerRegistrationKeys.CONFIG_MODULE]: {
      projectConfig: { http: { jwtSecret: "a-test-secret-of-at-least-32-characters" } },
    },
    [ContainerRegistrationKeys.LOGGER]: {
      info: () => {},
      error: () => {},
      warn: (line: string) => void warnings.push(line),
    },
  }

  await sendPasswordLink({ resolve: (name: string) => parts[name] } as never, "asha@example.com")

  expect(warnings).toEqual(["password link not sent kind=Error"])
  expect(captureError).toHaveBeenCalledWith(expect.any(Error), {
    label: "email_not_sent",
    template: "password-reset",
  })
  expect(String(jest.mocked(captureError).mock.calls[0]?.[0])).not.toContain("asha@example.com")
})
