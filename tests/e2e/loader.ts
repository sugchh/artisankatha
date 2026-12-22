import { createServer, request as ask } from "node:http"
import type { AddressInfo } from "node:net"

import { expect, type Locator, type Page, type Request } from "@playwright/test"

/** The page's loader (ADR 0159), which every page shows until it is ready. */
export const loader = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("status")
    .filter({ hasText: /^Loading$/ })

/**
 * The loader is all a page shows: alone in the middle of what the screen has left under the header,
 * with the footer below the screen.
 */
export async function expectLoader(page: Page) {
  const mark = loader(page).locator("svg")
  await expect(mark).toBeVisible()
  await expect(page.getByRole("main").getByRole("heading")).toHaveCount(0)
  const { width, height } = page.viewportSize()!
  const main = (await page.getByRole("main").filter({ visible: true }).boundingBox())!
  const drawn = (await mark.boundingBox())!
  expect(drawn.width).toBe(72)
  expect(drawn.height).toBe(72)
  // The header's height is written in the loader's classes, so it may be a few pixels out.
  expect(Math.abs(drawn.x + drawn.width / 2 - width / 2)).toBeLessThanOrEqual(8)
  expect(Math.abs(drawn.y + drawn.height / 2 - (main.y + height) / 2)).toBeLessThanOrEqual(4)
  const footer = page.getByRole("contentinfo").filter({ visible: true })
  if ((await footer.count()) > 0)
    expect((await footer.boundingBox())!.y).toBeGreaterThanOrEqual(height - 4)
}

/** Next.js's prefetches as a page makes them. */
type Prefetches = Readonly<{ settle: () => Promise<void> }>

/**
 * Watches a page's prefetches, from now on. The loader comes with them: Next.js fetches a link ahead
 * once it is on the screen, but for a page whose shape it holds from another link, such as a second
 * piece's. So `settle` waits until none has run for half a second.
 */
export function watchPrefetches(page: Page): Prefetches {
  const running = new Set<Request>()
  let last = 0
  page.on("request", (request) => {
    if (request.headers()["next-router-prefetch"]) running.add(request)
  })
  const ended = (request: Request) => {
    if (running.delete(request)) last = Date.now()
  }
  page.on("requestfinished", ended)
  page.on("requestfailed", ended)
  return {
    settle: async () => {
      const from = Date.now()
      const quiet = () => running.size === 0 && Date.now() - Math.max(last, from) > 500
      await expect.poll(quiet).toBe(true)
    },
  }
}

/**
 * Presses a link whose page is held back, reads the loader, and lets the page come. `whileItStands`
 * runs before that.
 */
export async function pressToLoader(
  page: Page,
  link: Locator,
  prefetches: Prefetches,
  whileItStands?: () => Promise<void>
) {
  await link.scrollIntoViewIfNeeded()
  await prefetches.settle()
  const release = await holdPages(page)
  await link.click()
  await expectLoader(page)
  await whileItStands?.()
  await release()
  await expect(loader(page)).toHaveCount(0)
}

/**
 * Holds each page a press asks for, but no prefetch. The answer lets them all go. With `prefetches`
 * it holds those too, as a slow connection does: the page pressed on then stands until they come.
 */
export async function holdPages(
  page: Page,
  { prefetches = false } = {}
): Promise<() => Promise<void>> {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route("**/*", async (route) => {
    const headers = route.request().headers()
    if (headers["rsc"] && (prefetches || !headers["next-router-prefetch"])) await held
    await route.fallback()
  })
  return async () => {
    release()
    await page.unroute("**/*")
  }
}

/**
 * The storefront on an address of its own, where a page's content comes 200 ms after its loader, as
 * from a server that has yet to read it. Playwright answers a page whole or not at all, so this
 * stands between the two. React hides what comes late and shows it up to 300 ms after the loader.
 */
export async function serveContentLate(storefront: string) {
  const server = createServer((incoming, outgoing) => {
    const headers = { ...incoming.headers, "accept-encoding": "identity" }
    const asked = ask(new URL(incoming.url!, storefront), { method: incoming.method, headers })
    asked.on("response", (answer) => {
      outgoing.writeHead(answer.statusCode!, answer.headers)
      if (incoming.headers["sec-fetch-dest"] !== "document") return void answer.pipe(outgoing)
      const parts: Buffer[] = []
      answer.on("data", (part: Buffer) => parts.push(part))
      answer.on("end", () => {
        const page = Buffer.concat(parts)
        const content = page.indexOf('<div hidden id="S:')
        outgoing.write(page.subarray(0, content))
        setTimeout(() => outgoing.end(page.subarray(content)), 200)
      })
    })
    asked.on("error", () => outgoing.destroy())
    incoming.pipe(asked)
  })
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening))
  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}
