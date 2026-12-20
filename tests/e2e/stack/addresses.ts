import { randomInt } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"

// Where the browser tests' stack answers: the addresses in both apps' .env.example. The config
// starts the stack on them, and a journey that talks to the backend itself reads them here.
export const STOREFRONT = "http://localhost:3000"
export const BACKEND = "http://localhost:9000"
/** The fake services (tests/fakes, ADR 0118). The config passes it to stack/backend.sh. */
export const FAKES = "http://127.0.0.1:4010"

/** The backend's start writes the publishable key into this file, and the storefront's reads it. */
export const KEY_FILE = path.join(__dirname, "..", "test-results", "publishable-key")

/** The publishable key, which a call to the Store API sends as the storefront does. */
export const publishableKey = () => readFileSync(KEY_FILE, "utf8").trim()

/** The header the backend reads a shopper's address from (ADR 0091). The storefront sets it. */
export const CLIENT_IP_HEADER = "x-ak-client-ip"

/**
 * The header the security check's token travels under (ADR 0135). The stack's backend runs under
 * Cloudflare's always-pass test secret, so the fake Cloudflare vouches for any token.
 */
export const TURNSTILE_TOKEN_HEADER = "x-turnstile-token"

/** The token Cloudflare's test widget hands a page, which the fake Cloudflare vouches for. */
export const TURNSTILE_TEST_TOKEN = "XXXX.DUMMY.TOKEN.XXXX"

/**
 * The header the edge sets with a shopper's address, which the storefront forwards (ADR 0091). A
 * browser that sends one counts against an address of its own, as the edge would count it.
 */
export const EDGE_IP_HEADER = "x-ak-edge-ip"

/** An address no other test uses, so Register's limit on tries counts no test against another. */
export const freshAddress = () =>
  `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`

/**
 * The token the courier's webhook carries in `x-api-key`, as stack/backend.sh sets it for the
 * stack's backend (ADR 0143): a journey posts a courier's scan with it, as Shiprocket would.
 */
export const COURIER_WEBHOOK_TOKEN = "fake-shiprocket-courier-token-not-for-production"

/** The key the stack's backend signs an order link under, as stack/backend.sh sets it (ADR 0145). */
export const ORDER_LINK_SECRET = "fake-order-link-secret-not-for-production"
