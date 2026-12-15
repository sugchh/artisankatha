import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { SourcesList } from "./sources-list"

// A craft page's sources (04 C.4, E.4.4a): one list under the history, each
// source's title linked and its publisher plain beside it, the day they were
// read said once when there are several and every one was read on the same
// day, and beside each source otherwise.

const odop = {
  title: "Nakshi Kantha",
  publisher: "One District One Product, National Portal of India",
  url: "https://www.india.gov.in/odop/nakshi-kantha",
  accessed_on: "2026-10-10",
}
const vam = {
  title: "Kantha, a South Asian quilting tradition",
  publisher: "Victoria and Albert Museum",
  url: "https://www.vam.ac.uk/articles/kantha",
  accessed_on: "2026-10-10",
}

const render = (sources: Parameters<typeof SourcesList>[0]["sources"]) =>
  renderToStaticMarkup(<SourcesList sources={sources} />)

describe("SourcesList", () => {
  it("links each source's title alone and names its publisher after it", () => {
    const markup = render([odop, vam])
    expect(markup).toContain(
      `<li><a href="${odop.url}">Nakshi Kantha</a>, One District One Product, National Portal of India.</li>`
    )
    expect(markup).toContain(
      `<li><a href="${vam.url}">Kantha, a South Asian quilting tradition</a>, Victoria and Albert Museum.</li>`
    )
  })

  it("says the day once when every source was read on it, and lists the sources without it", () => {
    const markup = render([odop, vam])
    expect(markup).toContain("All read on 10\u{a0}October 2026.")
    expect(markup.match(/read on/g)).toHaveLength(1)
  })

  it("dates each source when they were read on different days, or when one has no day recorded", () => {
    const later = { ...vam, accessed_on: "2026-10-12" }
    const differing = render([odop, later])
    expect(differing).not.toContain("All read on")
    expect(differing).toContain(`${odop.publisher}, read on 10\u{a0}October 2026.</li>`)
    expect(differing).toContain(`${vam.publisher}, read on 12\u{a0}October 2026.</li>`)

    const book = { title: "Kantha, a book" }
    const undated = render([odop, book])
    expect(undated).not.toContain("All read on")
    expect(undated).toContain(`${odop.publisher}, read on 10\u{a0}October 2026.</li>`)
    expect(undated).toContain("<li>Kantha, a book.</li>")
  })

  it("writes a source with no page as plain text, its publisher after its title", () => {
    const markup = render([{ title: "Kantha", publisher: "A Bengal press" }])
    expect(markup).toContain("<li>Kantha, A Bengal press.</li>")
  })

  it("dates a single source beside it", () => {
    const markup = render([odop])
    expect(markup).not.toContain("All read on")
    expect(markup).toContain(`${odop.publisher}, read on 10\u{a0}October 2026.</li>`)
  })
})
