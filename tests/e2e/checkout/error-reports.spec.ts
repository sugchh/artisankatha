import { createHmac } from "node:crypto"

import { expect, test, type APIRequestContext } from "@playwright/test"

import { FAKES, ORDER_LINK_SECRET } from "../stack/addresses"
import { RAZORPAY_FAKE, installCheckoutFakes, payHeldCheckout } from "./fakes"
import { checkoutFrom, fillAddress, openedOrders, payButton } from "./journey"

// The store's own (ADR 0150): a failure travels the whole way, from each app as it was built,
// through Sentry's own SDK, to the fake Sentry (tests/fakes/sentry). Each report names the failure
// and the record by fixed labels and ids, and the file and the line of the store's code it came
// from, with nothing about the shopper.

type Report = Readonly<{
  environment?: string
  tags?: Readonly<Record<string, string>>
  exception?: Readonly<{
    values?: readonly Readonly<{
      value?: string
      stacktrace?: Readonly<{ frames?: readonly Readonly<{ filename?: string }>[] }>
    }>[]
  }>
  request?: unknown
  user?: unknown
}>

const PROJECTS = { backend: 1, storefront: 2 }

/** The reports an app has sent under these tags, once there is one. */
async function reportsOf(
  request: APIRequestContext,
  app: keyof typeof PROJECTS,
  whose: (tags: Readonly<Record<string, string>>) => boolean
): Promise<Report[]> {
  let reports: Report[] = []
  await expect
    .poll(async () => {
      const response = await request.get(`${FAKES}/sentry/events?project=${PROJECTS[app]}`)
      reports = ((await response.json()) as Report[]).filter(({ tags }) => whose(tags ?? {}))
      return reports.length
    })
    .toBeGreaterThan(0)
  return reports
}

/** The report says nothing about the request or its shopper, and holds none of these words. */
function expectNothingPersonal(report: Report, words: readonly string[]) {
  expect(report.request).toBeUndefined()
  expect(report.user).toBeUndefined()
  for (const word of words) expect(JSON.stringify(report)).not.toContain(word)
}

const filesOf = ({ exception }: Report) =>
  (exception?.values ?? []).flatMap(
    ({ stacktrace }) => stacktrace?.frames?.map(({ filename }) => filename ?? "") ?? []
  )

// It orders a basket that no other case names: a payment that stops halfway goes on holding it.
test("a payment the backend can't finish reaches Sentry with its attempt, while the shopper is told to wait", async ({
  page,
  request,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  const email = await checkoutFrom(page, "/products/black-accent-square-lidded-basket")
  await fillAddress(page)
  const mobile = await page.getByRole("main").getByLabel("Mobile number").inputValue()
  await payButton(page).click()
  await expect.poll(() => openedOrders(page)).toHaveLength(1)
  const [orderId] = await openedOrders(page)

  // Razorpay goes down between settle's look at the payment and Medusa's own.
  const outage = (reads: "down" | "up") =>
    request.post(`${RAZORPAY_FAKE}/_fake/orders/${orderId}/outage`, { data: { reads, after: 1 } })
  expect((await outage("down")).ok()).toBe(true)
  await payHeldCheckout(page)
  await page.waitForURL(/\/order\/confirmed\/pending\?attempt=pa_/)
  const attempt = new URL(page.url()).searchParams.get("attempt")

  const [report] = await reportsOf(request, "backend", ({ attempt_id }) => attempt_id === attempt)
  expect(report).toMatchObject({
    environment: "development",
    tags: { label: "settle_failed", attempt_id: attempt },
  })
  expect(report!.exception?.values?.at(-1)?.value).toBe("Razorpay is unavailable (orderPayments)")
  expectNothingPersonal(report!, [email, mobile, "12 Lake Road"])
  // The store's own line that called Razorpay, though the failure crossed two workflows on its way.
  // The provider passes Razorpay's failure on as Medusa's error, so the stack starts there.
  expect(filesOf(report!)).toContainEqual(expect.stringMatching(/modules\/razorpay\/service\.ts$/))
  await outage("up")
})

test("a link to an order the database can't read reaches Sentry once from each app, with no query, no token and no unread stack", async ({
  request,
}) => {
  // Signed as the store signs one, for an order's id that Postgres refuses: a NUL character, then
  // an email address.
  const payload = {
    o: "order_\0asha@example.com",
    s: "view",
    e: Math.floor(Date.now() / 1000) + 600,
  }
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  const token = `${body}.${createHmac("sha256", ORDER_LINK_SECRET).update(body).digest("base64url")}`
  const opened = await request.get(`/order/${token}?from=email`, { maxRedirects: 0 })
  expect(opened.status()).toBe(303)

  const [storefront] = await reportsOf(
    request,
    "storefront",
    ({ label }) => label === "order_link_exchange_failed"
  )
  const [backend] = await reportsOf(
    request,
    "backend",
    ({ route }) => route === "/store/order-links/:token"
  )
  expect(storefront).toMatchObject({ tags: { status: "500" } })
  expect(backend).toMatchObject({ tags: { method: "GET", status: "500" } })
  expect(backend!.exception?.values?.at(-1)?.value).toMatch(/^\[query\] - /)
  for (const report of [storefront!, backend!]) expectNothingPersonal(report, [token, "asha"])
  // next build shortens the server's files, and a stack that Node.js read the maps for names none.
  const files = filesOf(storefront!)
  expect(files).not.toEqual([])
  expect(files.filter((file) => file.includes(".next/"))).toEqual([])
})
