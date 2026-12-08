const { readFileSync } = require("node:fs")
const path = require("node:path")

const { PAGES, STOREFRONT_URL } = require("./budgets.cjs")

// The cookie each row of the speed budget loads with, from the old repo's tests/lhci/session.cjs,
// set by Lighthouse CI before each page's load as its `puppeteerScript`. A row with `session`
// loads with the session cookie that the storefront's Sign in sets, and every other row as a
// visitor without it. Lighthouse clears no cookie between loads, so the script sets or removes it
// for every load. The old file also set two cookies for rows with `state`; they come back with
// slices 50 and 53, whose pages read them.
const BACKEND_URL = "http://localhost:9000"
// The publishable key that the browser tests' seed writes (tests/e2e/stack/backend.sh).
const KEY_FILE = path.join(__dirname, "..", "e2e", "test-results", "publishable-key")
const SHOPPER = {
  email: "lhci-shopper@artisankatha.test",
  // The backend refuses a password that holds the email's name (ADR 0089).
  password: "lighthouse-runs-password-not-for-production",
}
const ROWS = new Map(PAGES.map((page) => [page.path, page]))
const SESSION_COOKIE = "ak_jwt"

/** A POST to the backend's API, with its JSON answer. */
async function post(route, body, headers = {}) {
  const response = await fetch(`${BACKEND_URL}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(`${route} answered ${response.status}: is the browser tests' stack up?`)
  }
  return response.json()
}

// The stack's database is new at each run, so the first sign-in of a run fails, and the shopper
// registers as the storefront's Register does: an identity, then a customer for it.
let token
async function sessionToken() {
  if (token) return token
  const signIn = () => post("/auth/customer/emailpass", SHOPPER)
  const session = await signIn().catch(async () => {
    const registration = await post("/auth/customer/emailpass/register", SHOPPER)
    await post(
      "/store/customers",
      { email: SHOPPER.email, first_name: "Lighthouse", last_name: "Shopper" },
      {
        authorization: `Bearer ${registration.token}`,
        "x-publishable-api-key": readFileSync(KEY_FILE, "utf8").trim(),
      }
    )
    return signIn()
  })
  token = session.token
  return token
}

module.exports = async (browser, { url }) => {
  const { pathname, search } = new URL(url)
  const row = ROWS.get(`${pathname}${search}`)
  const page = await browser.newPage()
  try {
    if (row?.session) {
      await page.setCookie({
        name: SESSION_COOKIE,
        url: STOREFRONT_URL,
        value: await sessionToken(),
        httpOnly: true,
        sameSite: "Lax",
      })
    } else {
      await page.deleteCookie({ name: SESSION_COOKIE, url: STOREFRONT_URL })
    }
  } finally {
    await page.close()
  }
}
