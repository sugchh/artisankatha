import type { ImageNote } from "@artisankatha/shared"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { CraftContentDTO } from "@/lib/content"

import { creditCaption } from "@/lib/copy"

import { Figure } from "./figure"

// The caption rule (04 K.6, owner decision 8; 04 T4.4 step 1): a credit
// renders as a caption on the image itself only when its licence requires
// attribution, on a craft hero and on a product photograph alike, and there
// is no image credits page to send it to. The rule reads the recorded flag,
// never the licence's wording.

const hero: NonNullable<CraftContentDTO["hero"]> = {
  url: "https://media.localhost/kantha-making.webp",
  alt: "Stitching a kantha stole",
  credit: "Photo: Rina Das",
  requires_attribution: true,
}

const note: ImageNote = {
  image_id: "img_1",
  alt: "The whole stole",
  shot_type: "hero",
  is_actual_piece: true,
  source: "third_party",
  licence: "CC BY-SA 4.0",
  credit: "Photo: Amit Sen, Wikimedia Commons",
  requires_attribution: true,
}

describe("creditCaption", () => {
  it("is the credit only when the licence requires attribution", () => {
    expect(creditCaption(hero)).toBe("Photo: Rina Das")
    expect(creditCaption({ ...hero, requires_attribution: false })).toBeNull()
    expect(creditCaption(note)).toBe("Photo: Amit Sen, Wikimedia Commons")
    expect(creditCaption({ ...note, requires_attribution: false })).toBeNull()
  })

  it("is nothing without a credit, whatever the flag says", () => {
    expect(creditCaption({ ...hero, credit: null })).toBeNull()
    expect(creditCaption({ ...note, credit: null })).toBeNull()
  })
})

describe("Figure", () => {
  it("renders the credit as the figure's caption, under the image and never on it", () => {
    const markup = renderToStaticMarkup(
      <Figure caption={creditCaption(hero)}>
        <span>the image</span>
      </Figure>
    )
    expect(markup).toMatch(
      /^<figure[^>]*><span>the image<\/span><figcaption[^>]*>Photo: Rina Das<\/figcaption><\/figure>$/
    )
    expect(markup).not.toContain("<a ")
  })

  it("renders no caption element when there is nothing to say", () => {
    const markup = renderToStaticMarkup(
      <Figure caption={creditCaption({ ...hero, requires_attribution: false })}>
        <span>the image</span>
      </Figure>
    )
    expect(markup).not.toContain("<figcaption")
  })
})
