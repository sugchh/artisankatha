const { MetadataStorage } = require("@medusajs/framework/mikro-orm/core")

MetadataStorage.clear()

// A made-up key for the order link's token, since a developer's .env may hold their own. A suite
// mints a link's token in the process, under the same key as the booted backend (ADR 0145).
process.env.ORDER_LINK_SECRET = "made-up-order-link-secret-not-for-production"

// Made-up Razorpay keys. A developer's .env may hold real test keys, and no test may meet those.
process.env.RAZORPAY_KEY_ID = "rzp_test_notARealKey"
process.env.RAZORPAY_KEY_SECRET = "not-a-real-secret"
process.env.RAZORPAY_WEBHOOK_SECRET = "not-a-real-webhook-secret"

// A made-up Shiprocket API user and webhook token, since a developer's .env may hold real ones, and
// no test may meet them. Shiprocket's calls go to the fake Shiprocket that fakes-start.mjs starts
// for the HTTP tests (ADR 0141), and the suites that ask about a PIN code answer the delivery check
// in the process (helpers/shiprocket.ts). Where no fake runs, as in the unit tests, they go to a
// port where nothing answers. A suite posts a courier event with the token, which has the 32
// characters a secret of the store's own needs, and the mark production refuses (ADR 0143).
process.env.SHIPROCKET_EMAIL = "api-user@example.com"
process.env.SHIPROCKET_PASSWORD = "not-a-real-password"
process.env.SHIPROCKET_WEBHOOK_TOKEN = "made-up-courier-token-not-for-production"
process.env.SHIPROCKET_API_BASE_URL ||= "http://127.0.0.1:9/shiprocket"
// Each Jest worker books on an account of its own at the fake Shiprocket, which gives a number that
// it has had the order that it has. Two files that run at once number their orders alike.
process.env.SHIPROCKET_API_BASE_URL += `/account-${process.env.JEST_WORKER_ID ?? 1}`

// Made-up SES settings, since a developer's .env may hold a real SES key, and no test may meet it.
// SES's calls go to the fake SES that fakes-start.mjs starts for the HTTP tests (ADR 0127). Where
// no fake runs, as in the unit tests, they go to a port where nothing answers.
process.env.SES_REGION = "ap-south-1"
process.env.SES_SENDER_EMAIL = "orders@artisankatha.test"
process.env.SES_ACCESS_KEY_ID = "AKIAFAKESESTESTKEY00"
process.env.SES_SECRET_ACCESS_KEY = "not-a-real-secret-access-key"
process.env.SES_API_BASE_URL ||= "http://127.0.0.1:9/ses"
// The operator's new-order alert goes to an inbox of the tests' own, whatever your .env holds, and
// the fake SES keeps it (ADR 0139).
process.env.ORDER_ALERT_EMAIL = "new-orders@artisankatha.test"

// A made-up Google client, since a developer's .env may hold a real one. Medusa's Google provider
// calls Google at fixed addresses, so the suites that sign in with Google send those calls to the
// fake Google in the process (helpers/google.ts, ADR 0134).
process.env.GOOGLE_CLIENT_ID = "000000000000-notarealclient.apps.googleusercontent.com"
process.env.GOOGLE_CLIENT_SECRET = "not-a-real-google-client-secret"

// Cloudflare's always-pass test secret, since a developer's .env may hold their widget's own, and
// no test may meet it. The security check's calls go to the fake Cloudflare that fakes-start.mjs
// starts for the HTTP tests, which vouches for any token under this secret (ADR 0135). Where no
// fake runs, as in the unit tests, they go to a port where nothing answers.
process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA"
process.env.TURNSTILE_API_BASE_URL ||= "http://127.0.0.1:9/cloudflare"

// A Sentry address where nothing answers, since a developer's .env may hold a real one, and no test
// may send it an error. A suite that reads what the backend reports starts a client of its own
// first, which then stays (helpers/sentry.ts, ADR 0150).
process.env.SENTRY_DSN = "http://public@127.0.0.1:9/1"

// Each Jest worker on a Redis database of its own, from 2 up, so the courier's answers and the
// counts of tries that one file leaves never meet another file running at the same time, nor your
// own backend on database 0, nor the browser tests on database 1.
const redis = new URL(process.env.REDIS_URL)
redis.pathname = `/${1 + Number(process.env.JEST_WORKER_ID ?? 1)}`
process.env.REDIS_URL = redis.href

// A storefront address that fetch refuses to open: port 9 is one of the Fetch standard's bad
// ports. A change a test makes then never reaches a storefront that runs on this machine, such as
// your own npm run dev. The revalidate spec answers for the storefront at this address itself.
process.env.STOREFRONT_INTERNAL_URL = "http://127.0.0.1:9"

// Photographs go to the backend's own folder, whatever R2's settings in your .env say: no test
// writes to a real bucket (ADR 0115). A blank value wouldn't hold: Medusa's loadEnv fills it from
// .env.
process.env.FILE_STORAGE = "local"

// The booted backend never runs the job that finishes late payments on its schedule here
// (ADR 0138): a suite moves the clock, and the job would settle, lapse or refund its attempts
// between two lines of a test. Medusa loads the job with require, which this stand-in answers: a
// job of the same name that does nothing. reconcile.spec.ts runs the job's own run itself.
jest.mock("../src/jobs/reconcile-payment-attempts", () => ({
  __esModule: true,
  default: async () => {},
  config: { name: "reconcile-payment-attempts", schedule: "40 */2 * * * *" },
}))

// Nor the follow-up job (ADR 0168), which would send the emails of the orders whose clock a suite
// moved. follow-ups.spec.ts runs the job's own run itself.
jest.mock("../src/jobs/finish-follow-ups", () => ({
  __esModule: true,
  default: async () => {},
  config: { name: "finish-follow-ups", schedule: "20 3-59/5 * * * *" },
}))
