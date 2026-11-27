import path from "node:path"

import { defineConfig, devices } from "@playwright/test"

// The addresses in both apps' .env.example. The storefront is the build that npm run check made,
// and next.config.ts lets it resize photographs from the backend's /static/ folder only.
const STOREFRONT = "http://localhost:3000"
const BACKEND = "http://localhost:9000"
// The backend's start writes the publishable key into this file, and the storefront's reads it.
const KEY_FILE = path.join(__dirname, "test-results", "publishable-key")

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
      use: { ...devices["Pixel 7"], baseURL: STOREFRONT, viewport: { width: 360, height: 740 } },
    },
    {
      name: "laptop",
      testMatch: "browse/**/*.spec.ts",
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
      env: { KEY_FILE, PORT: new URL(BACKEND).port },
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
