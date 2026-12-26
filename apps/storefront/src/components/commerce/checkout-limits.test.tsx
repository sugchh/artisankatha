import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { useGuardedActionState } from "@/lib/action-state"
import { lookupDeliveryPin, type DeliveryLookupState } from "@/lib/actions/checkout"
import { EMPTY_ADDRESS_VALUES } from "@/lib/addresses"

import { CheckoutForm, type CheckoutFormProps } from "./checkout-form"
import { PaymentSection } from "./checkout-sections"
import { TurnstileWidget } from "./turnstile-widget"

// The checkout while paying online is closed to the shopper (ADR 0195): its card stays, turned off, and
// says why, as cash on delivery's does. With cash closed too there is nothing to press, and the words
// that say when paying online opens again stand in place of the ways to pay.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    ClockIcon: icon,
    InfoIcon: icon,
    LockIcon: icon,
    PauseIcon: icon,
    TriangleAlertIcon: icon,
    TruckIcon: icon,
  }
})
vi.mock("@/lib/actions/checkout", () => ({ lookupDeliveryPin: vi.fn(), startPayment: vi.fn() }))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
}))
vi.mock("@/components/commerce/razorpay-window", () => ({
  openRazorpay: vi.fn(),
  loadRazorpay: vi.fn(),
}))
vi.mock("@/components/commerce/turnstile-widget", () => ({ TurnstileWidget: vi.fn(() => null) }))

const WHY = "We can hold pieces for you 6 times a day while you pay."

const sectionOf = (onlineClosed: string | null, way: "razorpay" | "cod") =>
  renderToStaticMarkup(
    <PaymentSection
      choices={{
        online: "A secure payment window opens over this page.",
        onlineClosed,
        cod: "Pay ₹1,349 in cash when the parcel comes.",
        codFee: "No extra fee",
      }}
      cod={{ offered: true, reason: null }}
      way={way}
      onChoose={() => {}}
    />
  )
const onlineRadio = (markup: string) => /<input[^>]*value="razorpay"[^>]*>/.exec(markup)?.[0] ?? ""

describe("PaymentSection", () => {
  it("turns paying online off with why, in place of what it opens, while it is closed", () => {
    const markup = sectionOf(WHY, "cod")

    expect(markup).toContain(WHY)
    expect(markup).not.toContain("A secure payment window")
    expect(onlineRadio(markup)).toContain('aria-disabled="true"')
    expect(onlineRadio(markup)).not.toContain('checked=""')
  })

  it("offers it as before while it is open", () => {
    const markup = sectionOf(null, "razorpay")

    expect(markup).toContain("A secure payment window opens over this page.")
    expect(onlineRadio(markup)).not.toContain('aria-disabled="true"')
    expect(onlineRadio(markup)).toContain('checked=""')
  })
})

const PIN = "700029"
const CARDS = 'name="payment_mode"'
const SUBMIT = 'type="submit"'

/** The answer for the bag's PIN code, with cash on delivery offered or why it isn't. */
const answered = (reason: string | null): DeliveryLookupState => ({
  ok: true,
  pincode: PIN,
  state_code: "in-wb",
  district: "Kolkata",
  serviceable: true,
  delivery: { tone: "success", text: "We deliver to 700029.", note: "We deliver to 700029." },
  cod: reason === null ? { offered: true, reason: null } : { offered: false, reason },
})

/** The form as the server draws it, once the PIN code was answered, or before (null). */
function formOf(
  lookup: DeliveryLookupState,
  onlineClosed: string | null,
  over: Partial<CheckoutFormProps> = {}
) {
  vi.mocked(useGuardedActionState).mockImplementation(((action: unknown) => [
    action === lookupDeliveryPin ? lookup : null,
    "/act",
    false,
  ]) as never)
  return renderToStaticMarkup(
    <CheckoutForm
      defaults={{ ...EMPTY_ADDRESS_VALUES, postal_code: lookup === null ? "" : PIN }}
      finished={{ contact: null, address: null }}
      initialLookup={null}
      states={[{ code: "in-wb", name: "West Bengal" }]}
      account={{ name: "Asha Sen", email: "asha@example.com", saved: [], chosen: null }}
      labels={{ pay: "Pay ₹1,349", place: "Place order" }}
      delivery={{ name: "Standard delivery", fee: "₹99" }}
      choices={{
        online: "A secure payment window opens over this page.",
        onlineClosed,
        cod: "Pay ₹1,349 in cash when the parcel comes.",
        codFee: "No extra fee",
      }}
      codBeforePin="Enter your PIN code to see if cash on delivery is available."
      pauseNotice={null}
      agreement="By ordering you agree to the terms of sale."
      turnstile={null}
      {...over}
    />
  )
}
const NO_CASH = "Cash on delivery isn't available at this PIN code. Please pay online."
/** Another reason, as the answer has it: with a word of paying online, and alone (ADR 0204). */
const TOO_MUCH = "Cash on delivery is for orders up to ₹5,000, so please pay online for this one."
const TOO_MUCH_ALONE = "Cash on delivery is for orders up to ₹5,000."
const tooMuch = { ...answered(TOO_MUCH), codAlone: TOO_MUCH_ALONE } as DeliveryLookupState

describe("CheckoutForm while paying online is closed", () => {
  it("chooses cash on delivery and places the order with it, while cash is offered", () => {
    const markup = formOf(answered(null), WHY)

    expect(markup).toMatch(/<input[^>]*checked=""[^>]*value="cod"/)
    expect(markup).toContain(SUBMIT)
    expect(markup).toContain("Place order")
  })

  it("gives nothing to press when cash isn't offered either, and says when paying online opens again in place of both", () => {
    const markup = formOf(answered(NO_CASH), WHY)

    expect(markup.split(WHY)).toHaveLength(2)
    expect(markup).toMatch(/<h2 class="text-h3">Payment<\/h2>/)
    expect(markup).not.toContain(CARDS)
    expect(markup).not.toContain(SUBMIT)
    expect(markup).not.toContain("Place order")
    expect(markup).not.toMatch(/pay online\./i)
    // Another PIN code can open cash, so its field stays.
    expect(markup).toContain('name="postal_code"')
  })

  it("says why cash isn't offered beside it, in words that send nobody to pay online", () => {
    const markup = formOf(tooMuch, WHY)

    expect(markup).toContain(`${WHY} ${TOO_MUCH_ALONE}</p>`)
    expect(markup).not.toContain("please pay online")
    expect(markup).not.toContain(CARDS)
  })

  it("turns the button off, with cash's words as its reason, until the PIN code says whether cash is offered", () => {
    const markup = formOf(null, WHY)

    expect(markup).toContain(CARDS)
    expect(markup).not.toContain(SUBMIT)
    expect(markup).toMatch(
      /<button type="button" aria-disabled="true" aria-describedby="checkout-cod-reason"/
    )
  })

  it("says that ordering is paused, and no time to pay, while it is", () => {
    const markup = formOf(answered(NO_CASH), WHY, { pauseNotice: "Ordering is paused for now." })

    expect(markup).toContain("Ordering is paused for now.")
    expect(markup).not.toContain(WHY)
    expect(markup).not.toContain(SUBMIT)
  })

  it("leaves the ways to pay as they were while paying online is open", () => {
    for (const lookup of [null, answered(NO_CASH), answered(null)]) {
      const markup = formOf(lookup, null)
      expect(markup).toMatch(/<input[^>]*checked=""[^>]*value="razorpay"/)
      expect(markup).toContain(SUBMIT)
    }
  })

  it("says why the bag can't be ordered at all, when the page knows", () => {
    const markup = formOf(answered(null), WHY, { labels: null, noOrder: WHY })

    expect(markup.split(WHY)).toHaveLength(2)
    expect(markup).not.toContain(CARDS)
    expect(markup).not.toContain(SUBMIT)
  })

  it("says so for each way to pay, when neither takes the bag", () => {
    const over = { labels: null, noOrder: WHY, noCash: TOO_MUCH_ALONE }

    expect(formOf(null, WHY, over)).toContain(`${WHY} ${TOO_MUCH_ALONE}</p>`)
  })
})

describe("CheckoutForm while a payment of the shopper's own is open", () => {
  it("offers paying online, and says cash's reason in words that don't send the shopper there", () => {
    const markup = formOf(tooMuch, null, { paymentOpen: true })

    expect(markup).toContain(`>${TOO_MUCH_ALONE}</span>`)
    expect(onlineRadio(markup)).toContain('checked=""')
    expect(markup).toContain(SUBMIT)
    expect(formOf(tooMuch, null)).toContain(`>${TOO_MUCH}</span>`)
  })
})

describe("cash on delivery's security check that can't load", () => {
  it("names paying online only while it is open", () => {
    const turnstile = { siteKey: "a-key", action: "cod_placement" }
    const unavailable = () => vi.mocked(TurnstileWidget).mock.lastCall![0].unavailable

    formOf(answered(null), WHY, { turnstile })
    expect(unavailable()).toBe("The security check couldn't load. Reload the page to try again.")
  })
})
