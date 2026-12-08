import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import {
  buttonVariants,
  lightboxClose,
  lightboxStep,
  onKajalLink,
  pillLink,
  stepButton,
  stepperFrame,
} from "@/components/ui/button-variants"
import { inputStyles, selectStyles } from "@/components/ui/input-styles"

// ADR-186 (05 §2.3 rules 6 and 11): sutli edges every control, and a disabled
// control is dust on khadi inside a sutli edge, never jute. These hold the
// controls' finished class strings, and what the shared ones render, to it,
// so a jute edge or a jute disabled state cannot come back unnoticed. The
// lint rule (eslint.config.mjs) catches the same in one class string; these
// hold the pills whose classes are joined from several.

vi.mock("lucide-react", () => {
  const Icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { CheckIcon: Icon, ExternalLinkIcon: Icon, ChevronLeftIcon: Icon, ChevronRightIcon: Icon }
})
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: { pathname: string } }) => (
    <a href={href.pathname} {...rest}>
      {children}
    </a>
  ),
}))

describe("ADR-186: controls are edged in sutli and never jute", () => {
  it("draws a disabled filled button as dust on khadi inside a sutli edge", () => {
    for (const variant of ["primary", "neem"] as const) {
      const classes = buttonVariants({ variant })
      for (const state of ["disabled:", "aria-disabled:"]) {
        expect(classes).toContain(`${state}bg-khadi`)
        expect(classes).toContain(`${state}border-sutli`)
        expect(classes).toContain(`${state}text-dust`)
      }
      expect(classes).not.toMatch(/\bjute\b/)
    }
  })

  it("turns a disabled outline's edge sutli and its words dust, and rings the icon button in sutli", () => {
    const outline = buttonVariants({ variant: "outline" })
    expect(outline).toContain("aria-disabled:border-sutli")
    expect(outline).toContain("aria-disabled:text-dust")
    expect(buttonVariants({ variant: "ringed", size: "icon" })).toContain("border-sutli")
  })

  it("edges a filter pill that is a link in sutli on cotton, its words in kajal", () => {
    expect(pillLink).toContain("border-sutli")
    expect(pillLink).toContain("bg-cotton")
    expect(pillLink).toContain("text-kajal")
    expect(pillLink).not.toMatch(/\bjute\b/)
  })

  it("draws the lightbox's Close as the one jute edge, and an arrow at its end as a sutli ring", () => {
    // On the kajal backdrop a sutli edge would be lost, so Close takes jute, and the focus is cotton.
    expect(lightboxClose).toContain("border-jute")
    expect(lightboxClose).toContain("focus-visible:outline-cotton")
    expect(lightboxStep).toContain("aria-disabled:border-sutli")
    expect(lightboxStep).toContain("aria-disabled:text-sutli")
    expect(lightboxStep).not.toMatch(/\bjute\b/)
  })

  it("draws the stepper in a sutli edge, a button at its stop in dust", () => {
    expect(stepperFrame).toContain("border-sutli")
    expect(stepButton).toContain("aria-disabled:text-dust")
    expect(stepButton).not.toMatch(/\bjute\b/)
  })

  it("keeps a field's sutli edge when it is disabled or read-only", () => {
    for (const classes of [inputStyles, selectStyles]) {
      expect(classes).toContain("border-sutli")
      expect(classes).toContain("disabled:bg-khadi")
      expect(classes).not.toMatch(/\bjute\b/)
    }
    expect(inputStyles).toContain("read-only:bg-khadi")
  })

  it("keeps the checkbox's and the radio's sutli edge when disabled, on khadi", async () => {
    const { Checkbox, Radio, radioMark } = await import("@/components/ui/choice")
    const checkbox = renderToStaticMarkup(<Checkbox disabled />)
    const radio = renderToStaticMarkup(<Radio disabled />)
    for (const markup of [checkbox, radio]) {
      expect(markup).toContain("border-sutli")
      expect(markup).toContain("disabled:bg-khadi")
      expect(markup).not.toMatch(/\bjute\b/)
    }
    expect(radioMark.ring).toContain("border-sutli")
  })

  it("draws a Previous with no page to go to as a sutli edge and dust words", async () => {
    const { PaginationPrevious } = await import("@/components/ui/pagination")
    const markup = renderToStaticMarkup(<PaginationPrevious href={null} />)
    expect(markup).toContain('aria-disabled="true"')
    expect(markup).toContain("aria-disabled:border-sutli")
    expect(markup).toContain("aria-disabled:text-dust")
    expect(markup).not.toMatch(/\bjute\b/)
  })

  it.skip("slice 38: draws an option that cannot be chosen as dust on khadi inside a sutli edge", async () => {
    // @ts-expect-error slice 38: a piece's options come with its full page
    const { OptionPicker } = await import("@/components/product/option-picker")
    const markup = renderToStaticMarkup(
      <OptionPicker
        handle="kantha-throw"
        groups={[
          {
            title: "Colour",
            choices: [
              { value: "Indigo", variant_id: "variant_1", selected: true, reason: null },
              { value: "Madder", variant_id: "variant_2", selected: false, reason: "Sold out" },
              { value: "Ochre", variant_id: null, selected: false, reason: null },
            ],
          },
        ]}
      />
    )
    const disabled = markup.match(/<button[^>]*>/g) ?? []
    expect(disabled).toHaveLength(2)
    for (const chip of disabled) {
      expect(chip).toContain('aria-disabled="true"')
      expect(chip).toMatch(/\bborder-sutli\b/)
      expect(chip).toMatch(/\bbg-khadi\b/)
      expect(chip).toMatch(/\btext-dust\b/)
    }
    expect(markup).not.toMatch(/\bjute\b/)
  })

  it.skip("slice 37: edges a filter pill that is a link and a page number in sutli", async () => {
    // @ts-expect-error slice 37: the filter pills come with the shop's filters
    const { pillLink } = await import("@/lib/layout")
    const { PaginationLink } = await import("@/components/ui/pagination")
    expect(pillLink).toContain("border-sutli")
    const page = renderToStaticMarkup(
      <PaginationLink href={{ pathname: "/shop" }}>2</PaginationLink>
    )
    expect(page).toMatch(/class="[^"]*\bborder-sutli\b/)
    expect(page).not.toMatch(/\bjute\b/)
  })

  it.skip("slice 56: rings a timeline step still to come in sutli, and keeps its dashed connector jute", async () => {
    // @ts-expect-error slice 56: an order's timeline comes with the account's orders
    const { OrderTimeline } = await import("@/components/order/order-timeline")
    const markup = renderToStaticMarkup(
      <OrderTimeline
        label="Your order's progress"
        steps={[
          { key: "placed", name: "Placed", detail: null, state: "current" },
          { key: "packed", name: "Packed", detail: null, state: "upcoming" },
        ]}
      />
    )
    const markers = (markup.match(/class="[^"]*\bborder-2\b[^"]*"/g) ?? []).filter(
      (marker: string) => marker.includes("rounded-pill")
    )
    expect(markers).toHaveLength(2)
    expect(markers[1]).toMatch(/\bborder-sutli\b/)
    expect(markers.join(" ")).not.toMatch(/\bjute\b/)
    expect(markup).toMatch(/class="[^"]*\bborder-dashed\b[^"]*\bborder-jute\b/)
  })
})

// 05 §7.1: a link drawn as a button is an <a> with the variant's classes, and
// the global link rule (05 §6.1) underlines every <a>. Each pill variant but
// the link names its own "no underline", so the ringed Change password and an
// address's Edit read as buttons, as the outline Write a review does.
describe("05 §7.1: a link drawn as a button carries no underline but the link variant's", () => {
  it("takes the global link underline away in every pill variant, the ringed one included", () => {
    for (const variant of ["primary", "neem", "outline", "ringed"] as const) {
      expect(buttonVariants({ variant })).toMatch(/(^| )no-underline( |$)/)
    }
    expect(buttonVariants({ variant: "link" })).toMatch(/(^| )underline( |$)/)
  })
})

// The store's own case for the toast's two buttons (ADR 0086): on the kajal slip the focus line is
// cotton, as on the lightbox's dark ground.
describe("DESIGN.md's Toast: the buttons on the kajal slip", () => {
  it("draws Close as a cotton icon and Undo as haldi-soft words, each with a cotton focus line", () => {
    const close = buttonVariants({ variant: "onKajal", size: "icon" })
    expect(close).toContain("text-cotton")
    expect(onKajalLink).toContain("text-haldi-soft")
    for (const classes of [close, onKajalLink]) {
      expect(classes).toContain("focus-visible:outline-cotton")
    }
  })
})
