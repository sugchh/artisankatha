import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readPauseNotice } from "@/lib/data/storefront"

import { AnnouncementOrPause } from "./announcement-bar"

// What stands above the header: the
// record's announcement sentences while ordering is open, and the pause
// notice in their place while it is paused, both in the region named
// "Announcements". The switches' reader is stubbed; that the notice follows
// an Admin change is the end-to-end tier's.

vi.mock("@/lib/data/storefront", () => ({ readPauseNotice: vi.fn() }))

const notice = vi.mocked(readPauseNotice)

const render = async () => renderToStaticMarkup(await AnnouncementOrPause())

beforeEach(() => {
  vi.clearAllMocks()
})

describe("AnnouncementOrPause", () => {
  it("shows the announcement's sentences while ordering is open", async () => {
    notice.mockResolvedValue(null)

    const html = await render()

    expect(html).toContain('aria-label="Announcements"')
    expect(html).toContain("Cash on delivery on bags up to ₹5,000")
    expect(html).toContain("Free delivery from ₹1,500")
    expect(html).not.toContain("paused")
  })

  it("shows both sentences on a phone too, one under the other, since a listing and the empty bag leave free delivery to the bar", async () => {
    notice.mockResolvedValue(null)

    const html = await render()

    expect(html.match(/<p class="[^"]*">/g)).toHaveLength(2)
    expect(html).not.toMatch(/<p class="[^"]*\bhidden\b/)
    expect(html).toMatch(/<div class="[^"]*\bflex-col\b[^"]*\bmd:flex-row\b/)
  })

  it("shows the pause notice in the announcement's place while ordering is paused", async () => {
    notice.mockResolvedValue("Checkout is paused until Monday 12 October.")

    const html = await render()

    expect(html).toContain('aria-label="Announcements"')
    expect(html).toContain("Checkout is paused until Monday 12 October.")
    expect(html).toContain("lucide-pause")
    expect(html).not.toContain("Free delivery")
    expect(html).not.toContain('role="status"')
  })
})
