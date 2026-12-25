const { readFileSync } = require("node:fs")
const path = require("node:path")

const { PAGES, STOREFRONT_URL } = require("./budgets.cjs")
// Node 24 reads this TypeScript as it is, since nothing in it but its types needs a compiler.
const { saveAbout } = require("../e2e/stack/about.ts")

// The cookies each row of the speed budget loads with, from the old repo's tests/lhci/session.cjs,
// set by Lighthouse CI before each page's load as its `puppeteerScript`. A row with `session`
// loads with the session cookie that the storefront's Sign in sets. Confirm your email and Reset
// draw their whole page only for a browser holding a registration waiting for its code or a live
// password link, so a row with `state` loads with that cookie, as Register and the password
// email's link would leave it: a registration whose code went just now, for an email of the store's
// own test domain, and the token of a link that Forgot emailed the shopper, since the page asks the
// backend what became of its link and a made-up one would draw the expired link's page (ADR 0130, ADR
// 0131, ADR 0196). Every other row loads as a visitor holding none of them. Lighthouse clears no
// cookie between loads, so the script sets or removes each for every load.
//
// The /about row loads with six photographs, and the stack starts with no saved version. So the
// script saves one before that row's first load, as the operator does (ADR 0175), and not the seed,
// which the browser tests share and which knows About before its first save.
const BACKEND_URL = "http://localhost:9000"
// The fakes that stack.sh starts: the shopper's code is read from the fake SES (ADR 0130).
const FAKES = process.env.FAKES ?? "http://127.0.0.1:4010"
// The publishable key that the browser tests' seed writes (tests/e2e/stack/backend.sh).
const KEY_FILE = path.join(__dirname, "..", "e2e", "test-results", "publishable-key")
const SHOPPER = {
  email: "lhci-shopper@artisankatha.test",
  // The backend refuses a password that holds the email's name (ADR 0089).
  password: "lighthouse-runs-password-not-for-production",
}
// Register runs the security check: the stack's backend asks the fake Cloudflare under Cloudflare's
// always-pass test secret, which vouches for any token (ADR 0135).
const CHECKED = { "x-turnstile-token": "XXXX.DUMMY.TOKEN.XXXX" }
const STATE_EMAIL = "lhci-visitor@artisankatha.test"
const ROWS = new Map(PAGES.map((page) => [page.path, page]))
const NAMES = { session: "ak_jwt", register: "ak_register", reset: "ak_reset" }

/** A request to the backend's API, with its JSON answer. */
async function call(route, options) {
  const response = await fetch(`${BACKEND_URL}${route}`, options)
  if (!response.ok) {
    throw new Error(`${route} answered ${response.status}: is the browser tests' stack up?`)
  }
  return response.json()
}

/** A POST to the backend's API, with its JSON answer. */
const post = (route, body, headers = {}) =>
  call(route, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })

/** The text of every email to the shopper, from the fake SES, the newest last. */
async function emails() {
  const response = await fetch(`${FAKES}/ses/sent?to=${encodeURIComponent(SHOPPER.email)}`)
  return (await response.json()).messages.map(({ text }) => text ?? "")
}

/** The code in the newest code email to the shopper. */
async function emailedCode() {
  const code = (await emails()).at(-1)?.match(/\b\d{6}\b/)?.[0]
  if (!code) throw new Error("no code email reached the fake SES: is stack.sh's fake running?")
  return code
}

// The stack's database is new at each run, so the first sign-in of a run fails, and the shopper
// registers as the storefront's Register does: a sign-in, its emailed code, then a customer for it.
let token
async function sessionToken() {
  if (token) return token
  const signIn = () => post("/auth/customer/emailpass", SHOPPER)
  const session = await signIn()
    .then((answer) => (answer.verification_required ? Promise.reject() : answer))
    .catch(async () => {
      const registration = await post("/auth/customer/emailpass/register", SHOPPER, CHECKED)
      const bearer = { authorization: `Bearer ${registration.token}` }
      const code = { entity_id: SHOPPER.email, entity_type: "email", code_provider: "email-otp" }
      await post("/auth/verification/request", code, bearer)
      await post(
        "/auth/verification/confirm",
        { code: await emailedCode(), code_provider: "email-otp" },
        bearer
      )
      await post(
        "/store/customers",
        { first_name: "Lighthouse", last_name: "Shopper" },
        {
          ...bearer,
          "x-publishable-api-key": readFileSync(KEY_FILE, "utf8").trim(),
        }
      )
      return signIn()
    })
  token = session.token
  return token
}

/** The registration Register keeps once its code was sent (apps/storefront/src/lib/medusa/cookies.ts). */
function registration(nowSeconds) {
  return encodeURIComponent(
    JSON.stringify({
      first_name: "Lighthouse",
      last_name: "Visitor",
      email: STATE_EMAIL,
      next: "/account",
      token: "lhci-registration",
      sent_at: nowSeconds,
    })
  )
}

/** The tokens of the password links emailed to the shopper, the newest last. */
const emailedLinks = async () =>
  (await emails()).flatMap((text) => text.match(/(?<=\/reset-password\/)[\w.-]+/) ?? [])

/**
 * The token of a password link that works for five minutes more, asked of Forgot as the storefront
 * asks. Forgot takes 10 requests an hour for one email, so every load shares one link while it lasts.
 */
let link
async function resetToken(nowSeconds) {
  if (link && link.exp > nowSeconds + 5 * 60) return link.token
  // Forgot emails an account alone, so the shopper registers first.
  await sessionToken()
  const before = (await emailedLinks()).length
  // Not `post`: Forgot's 201 has no JSON to read.
  const answer = await fetch(`${BACKEND_URL}/auth/customer/emailpass/reset-password`, {
    method: "POST",
    headers: { "content-type": "application/json", ...CHECKED },
    body: JSON.stringify({ identifier: SHOPPER.email }),
  })
  if (!answer.ok) throw new Error(`Forgot answered ${answer.status}: no link to load Reset with`)
  // The email goes after the answer.
  for (let tries = 0; (await emailedLinks()).length === before; tries += 1) {
    if (tries === 100) throw new Error("no password link reached the fake SES in 10 seconds")
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const token = (await emailedLinks()).at(-1)
  // Without the form the row would pass on a lighter page than the shopper's.
  const cookie = `${NAMES.reset}=${token}`
  const page = await (
    await fetch(`${STOREFRONT_URL}/reset-password`, { headers: { cookie } })
  ).text()
  if (!page.includes("Save password")) throw new Error("/reset-password shows no form for its link")
  const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
  link = { token, exp }
  return token
}

/**
 * Saves About with the browser tests' six photographs, as the operator that run.sh names. The save
 * tells the storefront, so its next answer has them: without them the row would pass on a lighter
 * page than the operator's.
 */
async function savePhotographs() {
  const { OPERATOR_EMAIL: email, OPERATOR_PASSWORD: password } = process.env
  const { token } = await post("/auth/user/emailpass", { email, password })
  const headers = { authorization: `Bearer ${token}` }
  const { photographs } = await saveAbout({
    get: (route) => call(route, { headers }),
    post: (route, body) => post(route, body, headers),
  })
  const page = await (await fetch(`${STOREFRONT_URL}/about`)).text()
  // The resizer's address of a photograph holds the photograph's own.
  if (!photographs.every(({ url }) => page.includes(encodeURIComponent(url)))) {
    throw new Error("/about shows no photographs after the save: did it reach the storefront?")
  }
}
let aboutSaved

/** The cookies a row loads with, by their key in NAMES. */
async function cookiesFor(row) {
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (row?.session) return { session: await sessionToken() }
  if (row?.state === "register") return { register: registration(nowSeconds) }
  if (row?.state === "reset") return { reset: await resetToken(nowSeconds) }
  return {}
}

module.exports = async (browser, { url }) => {
  const { pathname, search } = new URL(url)
  if (pathname === "/about") await (aboutSaved ??= savePhotographs())
  const values = await cookiesFor(ROWS.get(`${pathname}${search}`))
  const page = await browser.newPage()
  try {
    for (const [key, name] of Object.entries(NAMES)) {
      if (values[key]) {
        await page.setCookie({
          name,
          url: STOREFRONT_URL,
          value: values[key],
          httpOnly: true,
          sameSite: "Lax",
        })
      } else {
        await page.deleteCookie({ name, url: STOREFRONT_URL })
      }
    }
  } finally {
    await page.close()
  }
}
