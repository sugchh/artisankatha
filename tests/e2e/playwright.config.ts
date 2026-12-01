import { defineConfig, devices } from "@playwright/test"

import { OPERATOR } from "./admin-api"
import { BACKEND, KEY_FILE, STOREFRONT } from "./stack/addresses"

// The storefront is the build that npm run check made, and next.config.ts lets it resize
// photographs from the backend's /static/ folder only.

const REVALIDATE = "browse/revalidate.spec.ts"

export default defineConfig({
  testDir: ".",
  forbidOnly: true,
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: { trace: "retain-on-failure" },
  // The old store's widths: a phone at 360 px, a laptop at 1,280 px, and Admin at 390 px.
  projects: [
    {
      name: "phone",
      testMatch: "browse/**/*.spec.ts",
      testIgnore: REVALIDATE,
      use: { ...devices["Pixel 7"], baseURL: STOREFRONT, viewport: { width: 360, height: 740 } },
    },
    {
      name: "laptop",
      testMatch: "browse/**/*.spec.ts",
      testIgnore: REVALIDATE,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
    // It changes a piece through Admin, and each change drops the catalogue for every page. So
    // it runs alone, after both browse projects, at the laptop's width (ADR 0051).
    {
      name: "revalidate",
      testMatch: REVALIDATE,
      dependencies: ["phone", "laptop"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "admin",
      testMatch: "admin/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: BACKEND,
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  // Playwright 1.65.1 starts these in this order, each once the one before answers, and stops
  // both after the tests. A port that answers already stops the run: close npm run dev first.
  webServer: [
    {
      command: "sh stack/backend.sh",
      url: `${BACKEND}/health`,
      env: {
        KEY_FILE,
        PORT: new URL(BACKEND).port,
        OPERATOR_EMAIL: OPERATOR.email,
        OPERATOR_PASSWORD: OPERATOR.password,
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: "sh stack/storefront.sh",
      url: STOREFRONT,
      env: { KEY_FILE, PORT: new URL(STOREFRONT).port, MEDUSA_BACKEND_URL: BACKEND },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
})
