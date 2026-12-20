import * as Sentry from "@sentry/node"

import { sentryOptions } from "../../lib/sentry"
import errorCheck from "../error-check"

// The store's own (ADR 0150): the check sends one error through the backend's own options, and says
// so only once it has gone.

it("sends one error with its made-up email and mobile number taken out, and says where to look", async () => {
  const bodies: string[] = []
  Sentry.init({
    ...sentryOptions({
      dsn: "https://public@sentry.invalid/1",
      environment: "test",
      release: undefined,
    }),
    transport: (options) =>
      Sentry.createTransport(options, async ({ body }) => {
        bodies.push(typeof body === "string" ? body : new TextDecoder().decode(body))
        return {}
      }),
  })
  const lines: string[] = []
  const logger = { info: (line: string) => void lines.push(line) }

  await errorCheck({ container: { resolve: () => logger } } as never)
  await Sentry.close()

  expect(bodies).toHaveLength(1)
  expect(bodies[0]).toContain("This is a check")
  expect(bodies[0]).toContain("[email], [phone]")
  expect(bodies[0]).not.toMatch(/asha|98300/)
  expect(lines).toEqual([expect.stringContaining("error-check: sent")])
})
