import { ABOUT_PHOTOGRAPH_COUNT, type AboutPlace } from "@artisankatha/shared"
import type { ReactNode } from "react"

import type { Screen } from "./screens"

import "./drawing.css"

// About as a shopper sees it, drawn a second time for the About editor (ADR 0175): the storefront's
// page, from its greeting to its last button, without the shell and the trail round it. Its markup
// follows components/information/about-page.tsx, about-opening.tsx and
// components/editorial/stall-statements.tsx in the storefront, and drawing.css has their numbers for
// each screen. A browser test holds the two drawings equal (tests/e2e/admin/about-editor.spec.ts), so
// a change to one is a change to the other. Both buttons are drawn, and lead nowhere here.
//
// The drawing says where each thing stands and how it looks. What stands there is the page's to give.

/** An icon of the store's, by the lines that Lucide draws it with (ISC licence). */
const Icon = ({ size, children }: { size: number; children: ReactNode }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
)

/** The three statements, each under its icon: how the stall buys, photographs and packs. */
const STATEMENTS = [
  {
    title: "first_statement_title",
    text: "first_statement_text",
    icon: (
      <>
        <path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2" />
        <path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2" />
        <path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8" />
        <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
      </>
    ),
  },
  {
    title: "second_statement_title",
    text: "second_statement_text",
    icon: (
      <>
        <path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" />
        <circle cx="12" cy="13" r="3" />
      </>
    ),
  },
  {
    title: "third_statement_title",
    text: "third_statement_text",
    icon: (
      <>
        <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
        <path d="M12 22V12" />
        <polyline points="3.29 7 12 12 20.71 7" />
        <path d="m7.5 4.27 9 5.15" />
      </>
    ),
  },
] as const satisfies readonly Readonly<{ title: AboutPlace; text: AboutPlace; icon: ReactNode }>[]

export function Drawing({
  screen,
  words,
  photograph,
}: {
  screen: Screen
  /** Draws one place's words. */
  words: (place: AboutPlace) => ReactNode
  /** Draws what fills a photograph's frame, the first of the six at 0. */
  photograph: (at: number) => ReactNode
}) {
  return (
    <div className="about-drawing" data-screen={screen}>
      <div className="about-opening">
        <div className="about-opening-words">
          <p className="about-greeting">{words("greeting")}</p>
          <h1 className="about-title">{words("title")}</h1>
          <p className="about-lead">{words("lead")}</p>
          <span className="about-button">{words("first_button")}</span>
        </div>
        <div className="about-photographs">
          {Array.from({ length: ABOUT_PHOTOGRAPH_COUNT }, (_, at) => (
            <div key={at} className="about-frame">
              {photograph(at)}
            </div>
          ))}
        </div>
      </div>
      <section className="about-owner">
        <h2 className="about-heading">{words("owner_heading")}</h2>
        <div className="about-owner-text">{words("owner_text")}</div>
      </section>
      <section className="about-works">
        <h2 className="about-heading">{words("works_heading")}</h2>
        <ul role="list" className="about-statements">
          {STATEMENTS.map(({ title, text, icon }) => (
            <li key={title}>
              <span className="about-disc">
                <Icon size={24}>{icon}</Icon>
              </span>
              <h3 className="about-statement-title">{words(title)}</h3>
              <p className="about-statement-text">{words(text)}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="about-close">
        <div className="about-close-words">
          <h2 className="about-heading">{words("close_heading")}</h2>
          <p className="about-close-line">{words("close_line")}</p>
        </div>
        <span className="about-button">
          {words("last_button")}
          <Icon size={20}>
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </Icon>
        </span>
      </section>
    </div>
  )
}
