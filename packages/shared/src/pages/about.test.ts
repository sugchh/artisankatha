import { describe, expect, it } from "vitest"

import { BUSINESS } from "../business"
import { AboutV1 } from "../contracts/about"
import { ABOUT_RELEASE_WORDS, paragraphsOf } from "./about"

describe("the release's words", () => {
  // About as the storefront said it on 24 December 2026, before the operator could change a word.
  it("say what About said while its words were a content file", () => {
    expect(ABOUT_RELEASE_WORDS).toEqual({
      greeting: "Namaskar!",
      title: "About the stall",
      lead: "We sell pieces from the crafts of India, starting with West Bengal, and send them anywhere in the country.",
      first_button: "See what's new",
      owner_heading: "Who runs the stall",
      owner_text:
        "ArtisanKatha is a project of Nanritam. It helps artisans from different regions of India earn a decent livelihood by selling their crafts.\n\nSPECTRA, under Nanritam, sells you the pieces and writes your invoice.",
      works_heading: "How the stall works",
      first_statement_title: "Bought from the makers",
      first_statement_text:
        "We buy every piece from the people who make it, or from those who work with them.",
      second_statement_title: "Photographed as it is",
      second_statement_text:
        "We take every photograph ourselves. A one-of-a-kind piece is shown itself, and a small-batch piece shows its batch, as its page says. Nothing is computer-generated or from a stock library.",
      third_statement_title: "Wrapped and boxed",
      third_statement_text: "Each piece goes out wrapped in paper, packed in a card box.",
      close_heading: "Come and look around",
      close_line: "Every piece in the stall, newest first.",
      last_button: "See what's new",
    })
  })

  it("name the seller as the business record does", () => {
    expect(ABOUT_RELEASE_WORDS.owner_text).toContain(BUSINESS.blurb)
    expect(ABOUT_RELEASE_WORDS.owner_text).toContain(
      `${BUSINESS.legal_name}, under ${BUSINESS.project_of}`
    )
  })

  it("are words the operator can save as they stand, once six photographs are chosen", () => {
    const photographs = Array.from({ length: 6 }, (_, at) => ({
      url: `https://media.artisankatha.test/${at}.webp`,
      alt: `Piece ${at}`,
    }))
    expect(AboutV1.parse({ words: ABOUT_RELEASE_WORDS, photographs }).words).toEqual(
      ABOUT_RELEASE_WORDS
    )
  })
})

describe("paragraphsOf", () => {
  it("parts a text at its line breaks, however many and of either kind", () => {
    expect(paragraphsOf("One.\n\nTwo.\r\n\r\n \r\nThree.\nFour.")).toEqual([
      "One.",
      "Two.",
      "Three.",
      "Four.",
    ])
    expect(paragraphsOf("One line.")).toEqual(["One line."])
  })

  it("leaves out a line that holds only characters nobody sees", () => {
    expect(paragraphsOf("One.\n\n\u200b\n\nTwo.")).toEqual(["One.", "Two."])
  })
})
