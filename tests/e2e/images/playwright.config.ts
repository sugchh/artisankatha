import dns from "node:dns"

import { defineConfig, devices } from "@playwright/test"

// The image check's own config (ADR 0162): the Caddy cases, and Admin's in this folder, against the
// store that run.mjs started from the images. The browser tests' config starts the stack that runs
// without Docker (ADR 0024), and lists none of these cases.

// The store's hosts are names under localhost, which are always this machine (RFC 6761). A browser
// knows it, and so does macOS, but Node asks the system, and a Linux without systemd-resolved
// answers that there is no such name. Playwright reads this file in every worker, and its requests
// look a name up with this function. Caddy's port is on 127.0.0.1 alone.
const lookup = dns.promises.lookup
dns.promises.lookup = ((name: string, options: dns.LookupAllOptions) =>
  lookup(name.endsWith(".localhost") ? "127.0.0.1" : name, options)) as typeof lookup

export default defineConfig({
  testDir: "..",
  testMatch: ["caddy.spec.ts", "images/*.spec.ts"],
  forbidOnly: true,
  // One case stops the storefront, so no case runs beside another.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    launchOptions: {
      // No test reaches an outside service: to this browser, only the store's own hosts exist.
      args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE *.localhost"],
    },
  },
})
