import { expect, test, type Page } from "@playwright/test"

import { signInCiShopper } from "../ci-shopper"

// What the store's answers tell a shopper's browser (ADR 0105). The unit test holds the policy's
// words. This file holds what reaches the browser: five headers on a page and two on a file of the
// build, pages that break none of the policy's rules, Razorpay's window let in, and a script from
// any other host refused. Razorpay's hosts answer from Playwright, so no case leaves the stack.

const DIARY = "/products/sky-blue-floral-diary"

/**
 * Each rule the page breaks, as "<path> <directive> <address>", from before its first script runs.
 * The list lives in the test, so a break that comes after a page's load, such as a prefetch the
 * policy refuses, stays on it when the next page loads.
 */
async function recordViolations(page: Page): Promise<string[]> {
  const seen: string[] = []
  await page.exposeBinding("reportViolation", (_source, violation: string) => {
    seen.push(violation)
  })
  await page.addInitScript(() => {
    // Playwright puts the binding on the window before this script runs. The Razorpay case below
    // fails if it ever doesn't, since it waits for one report.
    const { reportViolation } = window as Window & { reportViolation?: (text: string) => void }
    document.addEventListener("securitypolicyviolation", (event) => {
      reportViolation!(`${location.pathname} ${event.effectiveDirective} ${event.blockedURI}`)
    })
  })
  return seen
}

test("a page carries the policy and four more headers, and a file of the build only two", async ({
  page,
  request,
}) => {
  const response = await page.goto(DIARY)
  const headers = response!.headers()
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'")
  // The stack serves http, where an upgrade to https breaks every redirect (ADR 0105).
  expect(headers["content-security-policy"]).not.toContain("upgrade-insecure-requests")
  expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains; preload")
  expect(headers["x-content-type-options"]).toBe("nosniff")
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin")
  expect(headers["permissions-policy"]).toContain("camera=()")

  // The same policy on a redirect, a missing address and a route handler's answer.
  for (const path of ["/login/ended", "/no-such-page", "/api/listing-count"]) {
    const answer = (await request.get(path, { maxRedirects: 0 })).headers()
    expect(answer["content-security-policy"], path).toBe(headers["content-security-policy"])
    expect(answer["x-content-type-options"], path).toBe("nosniff")
  }

  const script = await page.locator('script[src*="/_next/static/"]').first().getAttribute("src")
  const file = (await request.get(script!)).headers()
  expect(file["x-content-type-options"]).toBe("nosniff")
  expect(file["strict-transport-security"]).toBe(headers["strict-transport-security"])
  expect(file["content-security-policy"]).toBeUndefined()
  expect(file["referrer-policy"]).toBeUndefined()

  // A photograph Next.js resizes is never read as anything but an image.
  const photo = await page.getByRole("main").locator("img").first().getAttribute("src")
  expect((await request.get(photo!)).headers()["x-content-type-options"]).toBe("nosniff")
})

test("no page breaks the policy as it loads, signed in or not, or as a shopper moves on", async ({
  page,
  context,
}) => {
  const violations = await recordViolations(page)
  const visit = async (paths: string[]) => {
    for (const path of paths) {
      await page.goto(path)
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
    }
  }
  await visit(["/", "/bag", "/login", "/register"])
  expect(violations).toEqual([])
  // Signed in, with a piece in the bag: the account and the checkout's form.
  await signInCiShopper(context)
  await page.goto(DIARY)
  await page.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  await visit(["/account", "/checkout", "/shop"])

  // A move by a link fetches the next page's data from the store, a request the policy reads.
  // The link moves the page only once React owns it, and a mark on the window shows the page
  // stayed loaded, which a full load would wipe.
  const link = page
    .getByRole("article")
    .filter({ hasText: "Sky Blue Floral Diary" })
    .getByRole("link")
    .first()
  const owned = () =>
    link.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps$")))
  await expect.poll(owned).toBe(true)
  await page.evaluate(() => Object.assign(window, { stayed: true }))
  await link.click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sky Blue Floral Diary")
  expect(await page.evaluate(() => "stayed" in window)).toBe(true)
  expect(violations).toEqual([])
})

test("Razorpay's script, frame and log reach the page, and a script from another host is refused", async ({
  page,
}) => {
  const violations = await recordViolations(page)
  await page.route("https://checkout.razorpay.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" })
  )
  await page.route("https://elsewhere.example/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" })
  )
  await page.route("https://api.razorpay.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Razorpay's window</p>" })
  )
  await page.route("https://lumberjack.razorpay.com/**", (route) =>
    route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } })
  )
  await page.goto(DIARY)

  const outcome = await page.evaluate(async () => {
    const load = (src: string) =>
      new Promise<string>((resolve) => {
        const element = document.createElement("script")
        element.src = src
        element.onload = () => resolve("loaded")
        element.onerror = () => resolve("refused")
        document.head.append(element)
      })
    // Chrome fires load on a frame the policy refuses too, so the list of breaks is the frame's
    // check.
    const frame = document.createElement("iframe")
    const framed = new Promise((resolve) => (frame.onload = resolve))
    frame.src = "https://api.razorpay.com/v1/checkout/public"
    document.body.append(frame)
    await framed
    return {
      razorpay: await load("https://checkout.razorpay.com/v1/checkout.js"),
      elsewhere: await load("https://elsewhere.example/script.js"),
      log: await fetch("https://lumberjack.razorpay.com/v2/m/logz", { method: "POST" }).then(
        (response) => response.status,
        () => "refused"
      ),
    }
  })
  expect(outcome).toEqual({ razorpay: "loaded", elsewhere: "refused", log: 204 })
  await expect
    .poll(() => violations)
    .toEqual([`${DIARY} script-src-elem https://elsewhere.example/script.js`])
})
