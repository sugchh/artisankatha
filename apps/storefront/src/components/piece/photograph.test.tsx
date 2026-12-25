import { getImageProps } from "next/image"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Photograph } from "./photograph"

// getImageProps reads the build's image settings, which a test doesn't have. So a stand-in hands
// back what it was asked for, with one address added, as the optimiser would add several, and the
// style Next.js gives every img, which hides the alt text while the file loads.
vi.mock("next/image", () => ({
  getImageProps: vi.fn((asked: { src: string }) => ({
    props: { ...asked, srcSet: `${asked.src}?w=640 640w`, style: { color: "transparent" } },
  })),
}))

const asked = vi.mocked(getImageProps)
const SRC = "http://localhost:9000/static/diary.webp"

beforeEach(() => {
  asked.mockClear()
})

describe("a piece's photograph", () => {
  it("asks Next.js for a 4:5 photograph of the width given, and writes the answer onto a plain img", () => {
    const html = renderToStaticMarkup(
      <Photograph src={SRC} width={640} sizes="44vw" fetch="lazy" />
    )

    expect(asked).toHaveBeenCalledExactlyOnceWith({
      src: SRC,
      alt: "",
      width: 640,
      height: 800,
      sizes: "44vw",
      loading: "lazy",
      fetchPriority: undefined,
    })
    expect(html).toMatch(/^<img [^>]*\/>$/)
    expect(html).toContain(`srcSet="${SRC}?w=640 640w"`)
    expect(html).toContain('alt="" width="640" height="800" sizes="44vw" loading="lazy"')
  })

  it.each([
    { fetch: "high", loading: "eager", priority: "high" },
    { fetch: "eager", loading: "eager", priority: undefined },
    { fetch: "lazy", loading: "lazy", priority: undefined },
    { fetch: "hidden", loading: "lazy", priority: "low" },
    { fetch: "low", loading: "eager", priority: "low" },
  ] as const)(
    "fetched $fetch is loading $loading with priority $priority",
    ({ fetch, loading, priority }) => {
      renderToStaticMarkup(<Photograph src={SRC} width={960} sizes="100vw" fetch={fetch} />)

      expect(asked).toHaveBeenCalledWith(
        expect.objectContaining({ height: 1200, loading, fetchPriority: priority })
      )
    }
  )

  it("is preloaded by React when it doesn't wait, at the same widths, and not when it waits or is low", () => {
    const draw = (fetch: "high" | "lazy" | "low") =>
      renderToStaticMarkup(<Photograph src={SRC} width={640} sizes="44vw" fetch={fetch} />)

    // React writes this link ahead of an img that loads at once. Next.js lifts it into the head.
    expect(draw("high")).toMatch(
      /^<link rel="preload" as="image" imageSrcSet="[^"]*\?w=640 640w" imageSizes="44vw" fetchPriority="high"\/><img /
    )
    expect(draw("lazy")).not.toContain("<link")
    expect(draw("low")).not.toContain("<link")
  })

  it("sits in the 4:5 khadi well, and a piece without one shows the well alone", () => {
    const well = renderToStaticMarkup(
      <Photograph src={null} width={640} sizes="44vw" fetch="lazy" />
    )
    const photo = renderToStaticMarkup(
      <Photograph src={SRC} width={640} sizes="44vw" fetch="lazy" />
    )

    expect(well).toBe('<div class="aspect-piece rounded-md bg-khadi"></div>')
    expect(asked).toHaveBeenCalledOnce()
    expect(photo).toContain('class="aspect-piece rounded-md bg-khadi w-full object-cover"')
  })

  it("fills its slide's 4:5 box, cropped round the middle, with the alt it is given, in a gallery", () => {
    const html = renderToStaticMarkup(
      <Photograph src={SRC} width={960} sizes="100vw" fetch="hidden" alt="Diary" look="slide" />
    )

    expect(asked).toHaveBeenCalledWith(expect.objectContaining({ alt: "Diary" }))
    expect(html).toContain('alt="Diary"')
    // The lightbox shows it whole (ADR 0182).
    expect(html).toContain('class="size-full rounded-md bg-khadi object-cover"')
  })

  it("is a 64 by 80 px thumbnail with no sizes, so Next.js gives it a 1x and a 2x address", () => {
    const html = renderToStaticMarkup(
      <Photograph src={SRC} width={64} fetch="lazy" look="thumbnail" />
    )

    expect(asked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ width: 64, height: 80, sizes: undefined, loading: "lazy" })
    )
    expect(html).toContain('class="block h-20 w-16 rounded-thumb bg-khadi object-cover"')
  })

  it("fills the lightbox's room whole and in its own shape, with no khadi and no corner", () => {
    const html = renderToStaticMarkup(
      <Photograph src={SRC} width={960} sizes="100vw" fetch="eager" alt="Diary" look="lightbox" />
    )

    // Its box is all the room there is, and the browser draws the photograph at the box's middle in
    // its own shape: how large that comes out is product.spec.ts's (ADR 0182).
    expect(html).toContain('class="size-full object-contain"')
    expect(html).toContain('style="color:transparent"')
  })

  it("is drawn at the size the lightbox zooms it to, past its slide's edges, keeping Next.js's style", () => {
    const html = renderToStaticMarkup(
      <Photograph
        src={SRC}
        width={960}
        sizes="1200px"
        fetch="eager"
        look="lightbox"
        zoomed={{ width: 1200, height: 1600 }}
      />
    )

    // Larger than its slide, which scrolls to pan it: it neither shrinks nor stops at the slide's
    // edge (ADR 0072).
    expect(html).toContain(
      'style="color:transparent;width:1200px;height:1600px;max-width:none;flex-shrink:0"'
    )
  })
})
