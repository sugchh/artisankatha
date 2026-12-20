import { defineConfig, devices, type PlaywrightTestProject } from "@playwright/test"

import { OPERATOR } from "./admin-api"
import { BACKEND, FAKES, KEY_FILE, STOREFRONT } from "./stack/addresses"

// The storefront is a build of npm run test:e2e's own, with a visitor count's token of zeros (ADR
// 0151), and next.config.ts lets it resize photographs from the backend's /static/ folder only.

const REVALIDATE = "browse/revalidate.spec.ts"

/**
 * The projects of one run. GitHub runs them in groups, each a job with a stack of its own (ADR
 * 0142), and E2E_PROJECTS names a job's group, such as "bag revalidate pause". A project then
 * waits only for the projects of its own group: one in another group runs on another stack, and
 * changes no catalogue that this one reads. Unset, every project runs, as on your Mac.
 */
function projectsOfGroup(projects: PlaywrightTestProject[]) {
  const names = process.env.E2E_PROJECTS?.split(" ").filter(Boolean) ?? []
  if (names.length === 0) return projects
  const unknown = names.filter((name) => !projects.some((project) => project.name === name))
  if (unknown.length > 0) throw new Error(`E2E_PROJECTS names no project ${unknown.join(", ")}`)
  return projects
    .filter((project) => project.name !== undefined && names.includes(project.name))
    .map((project) => ({
      ...project,
      dependencies: project.dependencies?.filter((name) => names.includes(name)),
    }))
}

export default defineConfig({
  testDir: ".",
  forbidOnly: true,
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    trace: "retain-on-failure",
    // No test reaches Cloudflare: to this browser the visitor count's host has no address. A case
    // about the count serves a stand-in for its script, before any name is looked up (ADR 0151).
    launchOptions: {
      args: ["--host-resolver-rules=MAP static.cloudflareinsights.com ~NOTFOUND"],
    },
  },
  // The old store's widths: a phone at 360 px, a laptop at 1,280 px, and Admin at 390 px.
  projects: projectsOfGroup([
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
    // The bag journey leaves one of a basket in stock through Admin while it runs, which drops
    // every page's cached catalogue, so it runs after the phone's and the laptop's journeys and
    // before the revalidation journey, as in the old store. It sets its own phone width at 360 px.
    {
      name: "bag",
      testMatch: "bag.spec.ts",
      dependencies: ["phone", "laptop"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "revalidate",
      testMatch: REVALIDATE,
      dependencies: ["phone", "laptop", "bag"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
    // The checkout's own cases sign shoppers of their own in and order diaries that no other case
    // reads, so they run beside the journeys. The old checkout.spec.ts comes in round 4. The order
    // link's journey (ADR 0145) places its orders as shoppers of its own too, of pieces no other
    // case buys, and ships them through Admin, so it runs with them, before pause.
    {
      name: "checkout",
      testMatch: ["checkout/**/*.spec.ts", "order/**/*.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
    // Register makes accounts of its own and reads no piece, so it runs beside the journeys.
    {
      name: "account",
      testMatch: "account/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
    // The facts form's journey makes draft pieces and saves their facts, and each change drops the
    // catalogue for every page. So Admin's cases run after both browse projects, as the bag's do. Two
    // journeys at once would take the same next free SKU, so one worker runs them all.
    {
      name: "admin",
      workers: 1,
      testMatch: "admin/**/*.spec.ts",
      dependencies: ["phone", "laptop"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: BACKEND,
        viewport: { width: 390, height: 844 },
      },
    },
    // Pausing ordering turns every Checkout off, so this runs after every project whose shoppers
    // pay (ADR 0126).
    {
      name: "pause",
      testMatch: "pause.spec.ts",
      dependencies: ["revalidate", "checkout", "account", "admin"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STOREFRONT,
        viewport: { width: 1280, height: 800 },
      },
    },
  ]),
  // Playwright 1.65.1 starts these in this order, each once the one before answers, and stops
  // all three after the tests. A port that answers already stops the run: close npm run dev first.
  webServer: [
    // The fake services, which the backend's Razorpay calls go to (ADR 0118).
    {
      command: "node ../fakes/server.mjs",
      url: `${FAKES}/health`,
      env: { PORT: new URL(FAKES).port },
      reuseExistingServer: false,
    },
    {
      command: "sh stack/backend.sh",
      url: `${BACKEND}/health`,
      env: {
        KEY_FILE,
        PORT: new URL(BACKEND).port,
        FAKES,
        OPERATOR_EMAIL: OPERATOR.email,
        OPERATOR_PASSWORD: OPERATOR.password,
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: "sh stack/storefront.sh",
      url: STOREFRONT,
      env: { KEY_FILE, PORT: new URL(STOREFRONT).port, MEDUSA_BACKEND_URL: BACKEND, FAKES },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
})
