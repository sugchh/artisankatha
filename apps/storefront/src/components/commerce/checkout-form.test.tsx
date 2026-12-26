// @vitest-environment happy-dom
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  loadRazorpay,
  openRazorpay as openRazorpayCheckout,
} from "@/components/commerce/razorpay-window"
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error"

import { STALE_ACTION_MESSAGE, useGuardedActionState } from "@/lib/action-state"
import {
  // @ts-expect-error slice 60: the store confirms no payment of its own yet
  confirmPayment,
  finishPayment,
  lookupDeliveryPin,
  startPayment,
  // @ts-expect-error slice 60: the store confirms no payment of its own yet
  type ConfirmState,
  type DeliveryLookupState,
  type PaymentState,
} from "@/lib/actions/checkout"
import {
  // @ts-expect-error slice 60: the online card names no ways to pay online yet
  ONLINE_METHODS,
  lookupAnswer,
  type CheckoutAccount,
} from "@/lib/checkout"
import { EMPTY_ADDRESS_VALUES as EMPTY_ADDRESS } from "@/lib/addresses"
import { HOLD_BAR_SLOT } from "@/lib/layout"

import { CheckoutForm, type CheckoutFormProps } from "./checkout-form"

// The checkout form's island (04 T6.5 step 2, E.4.7; 05 §7.6, §8.9; boards
// 4.14, 6.15, 6.16), rendered as the server renders it for each state its
// actions can answer, with the action states stubbed: the sections in
// order, each field's semantics, the state select, the payment cards with
// cash on delivery's reason, the button named by the amount in the phone's
// buy bar, the Delivery panel once the PIN is answered, the error summary of
// a failed submit with every field kept, a phone's finished sections as
// cards with Change, the hold's sentence once Pay is answered, and the
// declined notice of a redirect-mode return; signed in (TMA.4), the
// account's name and email as text, the saved addresses first with the
// chosen one checked, and a new address with its ticked "Save to my
// addresses" box. In a browser's DOM, the shopper's tries at the fields and
// the choices while Pay waits for its answer, and the choices they made,
// kept once a Place order's lost answer lands. The PIN's lookup, Change,
// Checkout's opening and the confirm run in a browser: the end-to-end
// tier's.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    CircleCheckIcon: icon,
    ClockIcon: icon,
    InfoIcon: icon,
    LockIcon: icon,
    TruckIcon: icon,
    PauseIcon: icon,
    TriangleAlertIcon: icon,
  }
})
vi.mock("@/lib/actions/checkout", () => ({
  lookupDeliveryPin: vi.fn(),
  startPayment: vi.fn(),
  confirmPayment: vi.fn(),
  // The store's own: Razorpay's window hands its payment to this server function (ADR 0137).
  finishPayment: vi.fn(),
}))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
}))
vi.mock("@/components/commerce/razorpay-window", () => ({
  openRazorpay: vi.fn(),
  loadRazorpay: vi.fn(),
}))
vi.mock("@/components/commerce/turnstile-widget", () => ({ TurnstileWidget: () => null }))

const hook = vi.mocked(useGuardedActionState)
const dispatch = "/act" as unknown as (payload: unknown) => void

type States = {
  lookup?: DeliveryLookupState
  payment?: PaymentState
  paying?: boolean
  confirm?: ConfirmState
}

const props: CheckoutFormProps = {
  // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
  defaults: { ...EMPTY_ADDRESS, email: "asha@example.com" },
  finished: { contact: null, address: null },
  states: [
    { code: "in-wb", name: "West Bengal" },
    { code: "in-od", name: "Odisha" },
  ],
  labels: {
    pay: "Pay ₹1,349",
    place: "Place order",
    // @ts-expect-error T10: the island says the hold itself, and the page's agreement the terms
    payNote: "When you press Pay, we hold these pieces for you for 10 minutes.",
    placeNote: "By placing this order you agree to the terms of sale and the returns policy.",
    placeUnanswered: (
      <>
        If you pressed Place order, look in <a href="/account">Your orders</a> before you try again,
        in case it went through.
      </>
    ),
  },
  total: "₹1,349",
  delivery: { name: "Standard delivery", fee: "₹99" },
  choices: {
    online: "A secure payment window opens over this page.",
    // @ts-expect-error slice 60: the online card names no ways to pay online yet
    methods: ONLINE_METHODS,
    cod: "Pay ₹1,349 in cash when the parcel comes. We'll call you to confirm your order before it leaves.",
    codFee: "No extra fee",
  },
  turnstile: { siteKey: "1x00000000000000000000AA", action: "cod_placement" },
  returned: null,
  initialLookup: null,
  redirectMode: false,
  codBeforePin: "Enter your PIN code to see if cash on delivery is available.",
  pauseNotice: null,
  agreement: (
    <>
      By ordering you agree to the <a href="/policies/terms">terms of sale</a>.
    </>
  ),
  account: { name: "Asha Sen", email: "asha@example.com", saved: [], chosen: null },
}

const render = (states: States = {}, over: Partial<CheckoutFormProps> = {}) => {
  hook.mockImplementation(((action: unknown) => {
    if (action === lookupDeliveryPin) return [states.lookup ?? null, dispatch, false]
    if (action === startPayment) return [states.payment ?? null, dispatch, states.paying ?? false]
    if (action === confirmPayment) return [states.confirm ?? null, dispatch, false]
    throw new Error("an action the form does not have")
  }) as never)
  // A PIN's answer arrives for the PIN typed, which its field then holds.
  const typed = states.lookup?.ok
    ? { defaults: { ...props.defaults, postal_code: states.lookup.pincode } }
    : {}
  return renderToStaticMarkup(<CheckoutForm {...props} {...typed} {...over} />)
}

/** The cash-on-delivery radio, enabled. */
const COD_OFFERED =
  /<input type="radio" (?![^>]*aria-disabled="true")[^>]*name="payment_mode" value="cod"\/>/

/** The Pay block, which is the phone's buy bar. */
const barOf = (markup: string) =>
  /<div data-buy-bar="total"[^>]*>[\s\S]*?<\/button><\/div>/.exec(markup)?.[0] ?? ""

const served: DeliveryLookupState = {
  ok: true,
  pincode: "700029",
  state_code: "in-wb",
  district: "Kolkata",
  serviceable: true,
  delivery: {
    tone: "success",
    text: "We deliver to 700029. Your order leaves by Monday 5 October and reaches you 7 to 11 October.",
    note: "We deliver to 700029.",
  },
  cod: { offered: true, reason: null },
}
const unserved: DeliveryLookupState = {
  ok: true,
  pincode: "794001",
  state_code: "in-ml",
  district: "Tura",
  serviceable: false,
  delivery: {
    tone: "danger",
    text: "We can't deliver to 794001 yet. Try another PIN code.",
    note: "We can't deliver to 794001 yet. Try another PIN code.",
  },
  cod: { offered: false, reason: "Cash on delivery needs a PIN code we deliver to." },
}
const saved = {
  ...EMPTY_ADDRESS,
  email: "asha@example.com",
  phone: "9876543210",
  first_name: "Asha",
  last_name: "Sen",
  address_1: "12 Lake Road",
  address_2: "Southern Avenue",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
}
const finished = {
  contact: ["asha@example.com", "+91 98765 43210"],
  address: "Asha Sen, 12 Lake Road, Southern Avenue, Kolkata, West Bengal 700029",
}

beforeEach(() => {
  hook.mockReset()
})

/** Sets a field's value as the browser does when the shopper changes it, so React hears it. */
function setValue(field: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(prototype.prototype, "value")!.set!.call(field, value)
  field.dispatchEvent(
    new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })
  )
}

describe("CheckoutForm", () => {
  it("lays the sections out in order, the account's contact first, every field with its semantics and no asterisk", () => {
    const markup = render()
    const order = ["Contact", "Delivery address", "Delivery", "Payment"].map((heading) =>
      markup.indexOf(`>${heading}</h2>`)
    )
    expect(order.every((index) => index > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // Checking out needs an account (ADR-226): its email is text, never a field.
    expect(markup).toContain("Signed in")
    expect(markup).not.toContain("No account needed")
    expect(markup).not.toContain('name="email"')
    expect(markup.indexOf("asha<wbr/>@example.com")).toBeLessThan(markup.indexOf('name="phone"'))
    // The names, then the PIN code, the city and the state, then the street.
    expect(markup.indexOf('name="last_name"')).toBeLessThan(markup.indexOf('name="postal_code"'))
    expect(markup.indexOf('name="province"')).toBeLessThan(markup.indexOf('name="address_1"'))
    expect(markup).toMatch(
      /<input id="[^"]+-phone" type="tel" inputMode="numeric" autoComplete="tel-national" required=""[^>]* name="phone"/
    )
    expect(markup).toMatch(
      /type="text" inputMode="numeric" autoComplete="postal-code" maxLength="6" required=""[^>]* name="postal_code"/
    )
    expect(markup).toMatch(
      /type="text" autoComplete="address-line1" required=""[^>]* name="address_1"/
    )
    expect(markup).toMatch(/type="text" autoComplete="address-level2" required=""[^>]* name="city"/)
    expect(markup).toMatch(
      /<select id="[^"]+-province" name="province" autoComplete="address-level1" required=""/
    )
    expect(markup).toContain('<option value="in-wb">West Bengal</option>')
    // The space is the word's own, so the field's name reads "Landmark Optional" (ADR 0095).
    expect(markup).toMatch(/Landmark<span class="[^"]*text-dust"> Optional<\/span>/)
    // No asterisk anywhere but in a class, which may hold calc's product.
    expect(markup.replace(/ class="[^"]*"/g, "")).not.toContain("*")
    expect(markup).not.toContain("We send your order and its link here.")
    expect(markup).toContain("The invoice goes to this address too.")
    expect(markup).toContain("6 digits. The state and city fill in from it.")
    // The mobile number's +91 sits in its own cell inside the field, after
    // the input so it follows the field's invalid state; the digits in 500.
    expect(markup).toMatch(
      /<input id="[^"]+-phone" type="tel"[^>]* class="peer [^"]* pl-20 font-medium tracking-digits"[^>]*\/><span aria-hidden="true" class="[^"]*bg-khadi[^"]*">\+91<\/span>/
    )
    // No section numbers, no rules between sections.
    expect(markup).not.toMatch(/>\s*0?[1-4][.)]\s/)
  })

  // It reads the phone's buy bar, the hold's note (slice 58) and the online card's methods
  // (slice 60), so it waits for the last of them; the store's own case after it reads its PIN part.
  it.skip("slice 60: names the button by the amount in the phone's buy bar, with the total over it, and keeps cash on delivery off until the PIN is answered", () => {
    const markup = render()
    // Sticky inside its track below 768px, and a block of the form from 768px up (ADR-195).
    expect(markup).toMatch(
      /<div class="(?=[^"]*\bmax-md:absolute\b)(?![^"]*\bmd:hidden\b)[^"]*\bmd:mt-8\b[^"]*"><div data-buy-bar="total" class="[^"]*\bmax-md:sticky max-md:bottom-0\b/
    )
    const bar = barOf(markup)
    expect(bar).toMatch(/<dt[^>]*>Total<\/dt><dd[^>]*>₹1,349<\/dd>/)
    expect(bar).toMatch(/<button type="submit" class="[^"]*"><svg[^>]*><\/svg>Pay ₹1,349<\/button>/)
    expect(markup).toContain("When you press Pay, we hold these pieces for you for 10 minutes.")
    expect(markup).toContain('<input type="hidden" name="provider" value="razorpay"/>')
    // Pay online is chosen, with Razorpay's methods as its tags.
    expect(markup).toContain("A secure payment window opens over this page.")
    // @ts-expect-error slice 60: the online card names no ways to pay online yet
    expect(ONLINE_METHODS.every((method) => markup.includes(`>${method}</span>`))).toBe(true)
    expect(markup).toMatch(
      /<input type="radio" class="[^"]*" aria-disabled="true"[^>]* name="payment_mode" value="cod"\/>/
    )
    expect(markup).toContain("Enter your PIN code to see if cash on delivery is available.")
    expect(markup).not.toContain("No extra fee")
    expect(markup).toContain("Enter your PIN code above to see the delivery dates.")
    expect(markup).not.toContain("holding your pieces")
    expect(markup).not.toContain("data-hold")
  })

  // The store's own: the case above without the buy bar, the hold and the methods.
  it("chooses paying online and keeps cash on delivery off, with its reason, until the PIN is answered", () => {
    const markup = render()
    expect(markup).toMatch(
      /<input type="radio" class="[^"]*" aria-labelledby="[^"]+-online"[^>]* name="payment_mode" checked="" value="razorpay"\/>/
    )
    expect(markup).toContain("A secure payment window opens over this page.")
    expect(markup).toMatch(
      /<input type="radio" class="[^"]*" aria-disabled="true"[^>]* aria-describedby="[^"]+-cod-reason" name="payment_mode" value="cod"\/>/
    )
    expect(markup).toMatch(
      /<span id="[^"]+-cod-reason"[^>]*>Enter your PIN code to see if cash on delivery is available\.<\/span>/
    )
    expect(markup).not.toContain("No extra fee")
    expect(markup).toContain("Enter your PIN code above to see the delivery dates.")
    // The button holds both its labels, and the way to pay chosen shows one (ADR 0095).
    expect(markup).toMatch(/<button type="submit"[^>]*>.*Pay ₹1,349.*Place order.*<\/button>/)
  })

  // It holds no phone's buy bar (slice 60), so the button is read in the form itself.
  it("disables Pay while ordering is paused, with the pause notice above it as its reason, and submits nothing", () => {
    const markup = render(
      { lookup: served },
      { pauseNotice: "Checkout is paused until Monday 12 October." }
    )
    expect(markup).toMatch(
      /<div[^>]*role="status"[^>]*id="pause-notice"[^>]*><svg[^>]*>.*?<\/svg><p class="font-bold">Checkout is paused until Monday 12 October\.<\/p><\/div>/
    )
    expect(markup).toMatch(
      /<button type="button" aria-disabled="true" aria-describedby="pause-notice" class="[^"]*"><span[^>]*>Pay ₹1,349<\/span><span[^>]*>Place order<\/span><\/button>/
    )
    expect(markup.indexOf("Checkout is paused")).toBeLessThan(markup.indexOf("Pay ₹1,349</span>"))
    expect(markup).not.toContain('type="submit"')
    expect(markup).not.toContain("By ordering you agree")
    // The rest of the form still works: the dates and cash on delivery stand.
    expect(markup).toContain("We deliver to 700029. Your order leaves by Monday 5 October")
    expect(markup).toMatch(COD_OFFERED)
  })

  it("says above the button what pressing Pay holds, while paying online is the choice, and what ordering agrees to, with its links", () => {
    const markup = render()
    expect(markup).toMatch(
      /<p class="[^"]*\btext-small\b[^"]*"><span class="hidden group-has-\[\[data-online\]:checked\]\/checkout:inline">When you press Pay, we hold your pieces for 10 minutes\. <\/span>By ordering you agree to the <a href="\/policies\/terms">terms of sale<\/a>\.<\/p><button type="submit"/
    )
  })

  it("writes the Delivery panel and offers cash on delivery, with no extra fee, once the PIN is answered for the bag", () => {
    const markup = render({ lookup: served })
    expect(markup).toMatch(
      /<span>Standard delivery<\/span><span class="[^"]*">₹99<\/span><\/p><p[^>]*>We deliver to 700029\. Your order leaves by Monday 5 October/
    )
    expect(markup).toMatch(COD_OFFERED)
    expect(markup).toContain("No extra fee")
    expect(markup).toContain(
      "Pay ₹1,349 in cash when the parcel comes. We&#x27;ll call you to confirm your order before it leaves."
    )
    expect(markup).not.toContain("Enter your PIN code to see if cash on delivery")
  })

  it("starts from a saved PIN's answer, read by the page, so the dates and cash on delivery stand before anything is typed", () => {
    hook.mockImplementation(((action: unknown, initial: unknown) => {
      if (action === lookupDeliveryPin) return [initial, dispatch, false]
      if (action === startPayment) return [null, dispatch, false]
      if (action === confirmPayment) return [null, dispatch, false]
      throw new Error("an action the form does not have")
    }) as never)
    const markup = renderToStaticMarkup(
      <CheckoutForm
        {...props}
        defaults={{ ...props.defaults, postal_code: "700029" }}
        initialLookup={served}
      />
    )
    expect(markup).toContain("We deliver to 700029. Your order leaves by Monday 5 October")
    expect(markup).toMatch(
      /<p id="[^"]+-postal_code-help" class="[^"]+">We deliver to 700029\.<\/p>/
    )
    // The saved city and state are the shopper's own: only an answer that
    // writes them says so (the end-to-end tier's, where the answer lands).
    expect(markup).not.toContain("City and state filled in")
    expect(markup).toMatch(COD_OFFERED)
  })

  it("keeps the address open while its PIN has no answer, since its PIN field would be hidden", () => {
    const markup = render({}, { defaults: saved, finished })
    expect(markup).toContain(">Contact</h2>")
    expect(markup).not.toContain(">Deliver to</h2>")
    expect(markup).toContain("Enter your PIN code above to see the delivery dates.")
  })

  it("puts the PIN's own answer under the PIN field: served as its help, unserved as its error, with cash on delivery's reason", () => {
    const servedMarkup = render(
      { lookup: served },
      { defaults: { ...props.defaults, postal_code: "700029" } }
    )
    expect(servedMarkup).toMatch(
      /<p id="[^"]+-postal_code-help" class="[^"]+">We deliver to 700029\.<\/p>/
    )
    expect(servedMarkup).not.toContain("6 digits. The state and city fill in from it.")

    const unservedMarkup = render(
      { lookup: unserved },
      { defaults: { ...props.defaults, postal_code: "794001" } }
    )
    expect(unservedMarkup).toMatch(
      /aria-invalid="true" aria-describedby="[^"]+-postal_code-help [^"]+-postal_code-error"[^>]* name="postal_code"/
    )
    expect(unservedMarkup).toMatch(
      /<p id="[^"]+-postal_code-error"[^>]*>.*We can&#x27;t deliver to 794001 yet\. Try another PIN code\.<\/p>/
    )
    expect(unservedMarkup).toContain("Cash on delivery needs a PIN code we deliver to.")
    expect(unservedMarkup).not.toContain("Standard delivery")

    // A PIN typed since the answer keeps the field's own help, and the
    // Delivery section and cash on delivery wait for its own answer.
    const retyped = render(
      { lookup: served },
      { defaults: { ...props.defaults, postal_code: "70002" } }
    )
    expect(retyped).toContain("6 digits. The state and city fill in from it.")
    expect(retyped).not.toContain("Standard delivery")
    expect(retyped).toContain("Enter your PIN code above to see the delivery dates.")
    expect(retyped).not.toMatch(COD_OFFERED)
  })

  it("says a PIN asked for cash on delivery while the courier cannot be reached is served, its date to follow, and cash on delivery off for now", () => {
    // The PIN route's answer, which fails cash on delivery closed in an outage (04 D.5).
    const markup = render({
      lookup: lookupAnswer("700029", {
        state_code: "in-wb",
        state_name: "West Bengal",
        district_suggestion: "Kolkata",
        serviceable: false,
        cod_available: false,
        cod_reason: "serviceability_unavailable",
        promise: null,
      }),
    })
    const pinField = /<input [^>]*name="postal_code"[^>]*\/>/.exec(markup)?.[0] ?? ""
    expect(pinField).toContain('name="postal_code"')
    expect(pinField).not.toContain('aria-invalid="true"')
    expect(pinField).not.toContain("-postal_code-error")
    expect(markup).toMatch(
      /<p id="[^"]+-postal_code-help" class="[^"]+">We deliver to 700029\.<\/p>/
    )
    expect(markup).not.toContain("We can&#x27;t deliver to")
    expect(markup).toContain(
      "We deliver to 700029. We&#x27;ll email you the delivery date once your order is packed."
    )
    expect(markup).toMatch(
      /<input type="radio" class="[^"]*" aria-disabled="true"[^>]* aria-describedby="[^"]+-cod-reason" name="payment_mode" value="cod"\/>/
    )
    expect(markup).toMatch(
      /<span id="[^"]+-cod-reason"[^>]*>We can&#x27;t check cash on delivery for this PIN code just now\. Pay online, or try again in a few minutes\.<\/span>/
    )
    expect(markup).not.toContain("Cash on delivery needs a PIN code we deliver to.")
    // Pay online is chosen, and can be.
    expect(markup).toMatch(
      /<input type="radio" class="[^"]*" aria-labelledby="[^"]+-online"[^>]* name="payment_mode" checked="" value="razorpay"\/>/
    )
  })

  it("names the rule that keeps cash on delivery off this bag", () => {
    const markup = render({
      lookup: {
        ...served,
        cod: {
          offered: false,
          reason: "Cash on delivery is for orders up to ₹5,000, so please pay online for this one.",
        },
      },
    })
    expect(markup).toMatch(
      /<input type="radio" class="[^"]*" aria-disabled="true"[^>]* aria-describedby="([^"]+-cod-reason)" name="payment_mode" value="cod"\/>/
    )
    expect(markup).toMatch(
      /<span id="[^"]+-cod-reason"[^>]*>Cash on delivery is for orders up to ₹5,000, so please pay online for this one\./
    )
    expect(markup).not.toContain("No extra fee")
  })

  it("shows the error summary of a failed submit with a link per problem, marks the fields and keeps what was typed", () => {
    const markup = render({
      payment: {
        ok: false,
        code: "invalid_address",
        message: "Fix 2 things to continue",
        errors: {
          phone: "Enter a 10-digit mobile number.",
          postal_code: "Enter all 6 digits of your PIN code, like 700019.",
        },
        // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
        fields: { ...EMPTY_ADDRESS, phone: "12345", email: "asha@example.com", city: "Kolkata" },
      },
    })
    expect(markup).toMatch(/<div tabindex="-1" aria-labelledby="[^"]+-problems"/)
    expect(markup).toContain("Fix 2 things to continue")
    expect(markup).toMatch(/<a href="#[^"]+-phone"[^>]*>Enter a 10-digit mobile number\.<\/a>/)
    // The summary follows the form's order, the mobile number before the PIN.
    expect(markup.indexOf('-phone"')).toBeLessThan(markup.indexOf('-postal_code"'))
    expect(markup).toMatch(
      /aria-invalid="true" aria-describedby="[^"]+-phone-help [^"]+-phone-error"[^>]* name="phone" value="12345"/
    )
    expect(markup).toContain('value="Kolkata"')
    expect(markup).toContain("Enter all 6 digits of your PIN code, like 700019.")
  })

  it("shows a Pay that got no answer as the connection notice under the button, focusable, with every field kept", () => {
    const markup = render({
      payment: {
        ok: false,
        code: "connection_failed",
        message: "Check your connection, then try again.",
        fields: {
          ...EMPTY_ADDRESS,
          phone: "9876543210",
          // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
          email: "asha@example.com",
          city: "Kolkata",
        },
      },
    })
    expect(markup).toMatch(
      /<div role="status" aria-atomic="true"[^>]*><div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*" tabindex="-1"><svg[^>]*><\/svg><p><span class="block font-bold">We didn(&#x27;|')t hear back from the stall<\/span> <span class="block text-small">Check your connection, then try again\.<\/span><\/p><\/div><\/div>/
    )
    // Pay takes no money, so it adds nothing about orders.
    expect(markup).not.toContain("Your orders")
    expect(markup).toMatch(/name="phone" value="9876543210"/)
    expect(markup).toContain('value="Kolkata"')
  })

  it.skip("slice 59: adds the line to look in Your orders first when Place order got no answer, linked to the account", () => {
    const markup = render({
      payment: {
        ok: false,
        code: "connection_failed",
        message: "Check your connection, then try again.",
        // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
        fields: { ...EMPTY_ADDRESS, email: "asha@example.com" },
        mayHavePlaced: true,
      },
    })
    expect(markup).toMatch(
      /Check your connection, then try again\.<\/span><span class="mt-1 block text-small">If you pressed Place order, look in <a href="\/account">Your orders<\/a> before you try again, in case it went through\.<\/span><\/p>/
    )
  })

  // The old case "never shows a confirm that got no answer as a failure" reads the store's own
  // confirm in a browser's DOM, under "once Razorpay's Checkout returns paid".

  it("collapses the sections the bag already holds into cards with Change on a phone, keeping their fields in the form", () => {
    const markup = render({ lookup: served }, { defaults: saved, finished, initialLookup: served })
    expect(markup).toMatch(
      /<div class="[^"]*md:hidden"><span[^>]*><svg[^>]*><\/svg><\/span><div class="min-w-0 flex-1"><h2 class="[^"]*uppercase">Contact<\/h2><p[^>]*>asha<wbr\/>@example\.com<\/p><p[^>]*>\+91 98765 43210<\/p><\/div><button type="button" class="[^"]*">Change<span class="sr-only"> contact<\/span><\/button><\/div>/
    )
    expect(markup).toMatch(
      /<h2 class="[^"]*uppercase">Deliver to<\/h2><p[^>]*>Asha Sen, 12 Lake Road, Southern Avenue, Kolkata, West Bengal 700029<\/p><\/div><button type="button" class="[^"]*">Change<span class="sr-only"> delivery address<\/span>/
    )
    // Hidden below 768px, whole from it, and still sent with the form.
    expect(markup.match(/<div class="max-md:hidden">/g)).toHaveLength(2)
    expect(markup).toContain('name="phone"')
    expect(markup).toContain('name="address_1" value="12 Lake Road"')
  })

  it("opens a finished section that has an error, and leaves one the bag does not hold open", () => {
    const failed = render(
      {
        payment: {
          ok: false,
          code: "invalid_address",
          message: "Fix 1 thing to continue",
          errors: { address_1: "Enter your house, flat or building." },
          fields: { ...saved, address_1: "" },
        },
      },
      { defaults: saved, finished }
    )
    expect(failed).toContain(">Contact</h2>")
    expect(failed).not.toContain(">Deliver to</h2>")
    expect(failed.match(/<div class="max-md:hidden">/g)).toHaveLength(1)

    // An unserved saved PIN opens the address too, with its refusal under the field.
    expect(
      render({ lookup: unserved }, { defaults: { ...saved, postal_code: "794001" }, finished })
    ).not.toContain(">Deliver to</h2>")

    expect(render({}, { finished: { contact: null, address: null } })).not.toContain("Change")
  })

  it("states the hold's deadline for a screen reader once Pay is answered, with the live regions in place and the button still there", () => {
    const markup = render({
      payment: {
        ok: true,
        // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
        fields: { ...EMPTY_ADDRESS, email: "asha@example.com" },
        attempt: {
          id: "pa_1",
          seconds_left: 582,
          hold: "We're holding your pieces until 2:32 pm.",
        },
        // The store's own name for Razorpay's fields, which the window opens with.
        handoff: {
          key: "rzp_test_x",
          order_id: "order_1",
          amount: 134_900,
          currency: "INR",
          prefill: { name: "Asha Sen", email: "asha@example.com", contact: "+919876543210" },
        },
      },
    })
    // The sentence has an id, and Pay names it as its description (the design review's F2).
    expect(markup).toContain(
      '<p id="hold-sentence" class="sr-only">We&#x27;re holding your pieces until 2:32 pm.</p>'
    )
    expect(markup).toMatch(/<button type="submit" aria-describedby="hold-sentence"/)
    // The count is drawn into the page's slot in the browser, and the dialog fetched when it ends.
    expect(markup).not.toContain("data-hold-bar")
    expect(markup).not.toContain("Try paying again")
    expect(markup).toMatch(/<p role="status" aria-atomic="true" class="sr-only"><\/p>/)
    expect(markup).toMatch(/<p role="alert" aria-atomic="true" class="sr-only"><\/p>/)
    // Pay stays a submit: the server answers the same attempt while nothing has changed. The form
    // holds no phone's buy bar (slice 60), so the button is read in the form itself, with both its
    // labels (ADR 0095).
    expect(markup).toMatch(/<button type="submit"[^>]*>.*Pay ₹1,349.*<\/button>/)
    expect(markup).not.toContain("Pay now")
  })

  it.skip("slice 60: says Starting payment, busy, while the action runs, and shows the declined notice after a redirect-mode refusal", () => {
    expect(barOf(render({ paying: true }))).toMatch(
      /<button type="submit" aria-busy="true" class="[^"]*"><svg data-slot="spinner"[^>]*aria-hidden="true"[^>]*>.*?<\/svg>Starting payment<\/button>/
    )
    const declined = render(
      {},
      {
        // @ts-expect-error slice 60: the store confirms no payment of its own yet
        returned: {
          lead: "Payment didn't go through.",
          rest: "Try again. If any money left your account, it comes back within 5 to 7 working days.",
        },
      }
    )
    expect(declined).toContain("Payment didn&#x27;t go through.")
    expect(declined).toContain("it comes back within 5 to 7 working days.")
  })
})

describe("CheckoutForm signed in", () => {
  const account: CheckoutAccount = {
    name: "Priya Sen",
    email: "priya@example.com",
    saved: [
      {
        id: "caddr_1",
        name: "Priya Sen",
        line: "Flat 4B, Rosewood Apartments, 12 Lake Road, Ballygunge, Kolkata, West Bengal 700029",
        pincode: "700029",
      },
      {
        id: "caddr_2",
        name: "Ananya Sen",
        line: "House 22, Station Road, Bhubandanga, Bolpur, West Bengal 731204",
        pincode: "731204",
      },
    ],
    chosen: "caddr_1",
  }
  const signedIn = (over: Partial<CheckoutAccount> = {}) =>
    render(
      {},
      {
        account: { ...account, ...over },
        // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
        defaults: { ...EMPTY_ADDRESS, email: "priya@example.com", phone: "9830012345" },
      }
    )

  it("shows the account's name and email as text, with no email field, and the phone prefilled", () => {
    const markup = signedIn()
    expect(markup).toContain("Priya Sen")
    // The email breaks before its "@" first.
    expect(markup).toContain("priya<wbr/>@example.com")
    expect(markup).not.toContain('name="email"')
    expect(markup).not.toContain("No account needed")
    expect(markup).toContain("Signed in")
    expect(markup).toMatch(
      /name="phone"[^>]*value="9830012345"|value="9830012345"[^>]*name="phone"/
    )
  })

  it("offers the saved addresses first, the chosen one checked, sending its id and no address fields", () => {
    const markup = signedIn()
    const radios = [...markup.matchAll(/<input type="radio"[^>]*name="address_id"[^>]*\/>/g)].map(
      ([radio]) => radio
    )
    expect(radios.map((radio) => /value="([^"]*)"/.exec(radio)?.[1])).toEqual([
      "caddr_1",
      "caddr_2",
      "",
    ])
    expect(radios[0]).toContain('checked=""')
    expect(radios[1]).not.toContain('checked=""')
    expect(markup).toContain("A new address")
    expect(markup.indexOf("Flat 4B, Rosewood Apartments")).toBeLessThan(
      markup.indexOf("A new address")
    )
    // The new address's fields stay in the form, hidden and disabled, posting nothing.
    expect(markup).toMatch(
      /<fieldset hidden="" disabled="" class="min-w-0">[\s\S]*name="postal_code"/
    )
    expect(markup).not.toContain('name="save_address"')
  })

  it("offers a new address with its fields and a ticked Save to my addresses box", () => {
    for (const markup of [signedIn({ chosen: null }), signedIn({ saved: [], chosen: null })]) {
      expect(markup).toMatch(/<fieldset class="min-w-0">[\s\S]*name="postal_code"/)
      expect(markup).toMatch(/<input type="checkbox"[^>]*name="save_address"[^>]*checked=""/)
      expect(markup).toContain("Save to my addresses")
    }
    expect(signedIn({ saved: [], chosen: null })).not.toContain('name="address_id"')
  })

  it("folds what the bag holds on a phone, the chosen saved address among it", () => {
    const markup = render(
      { lookup: served },
      {
        account,
        // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
        defaults: { ...EMPTY_ADDRESS, email: "priya@example.com", phone: "9830012345" },
        finished: {
          contact: ["priya@example.com", "+91 98300 12345"],
          address: "Priya Sen, Flat 4B, Rosewood Apartments, Kolkata, West Bengal 700029",
        },
        initialLookup: served,
      }
    )
    expect(markup).toContain('Change<span class="sr-only"> contact</span>')
    expect(markup).toContain('Change<span class="sr-only"> delivery address</span>')
  })
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

describe("CheckoutForm while Pay waits for its answer", () => {
  // The form in a browser's DOM, its actions' states stubbed as in the
  // markup's tests: the shopper presses Pay and, while its answer is out,
  // tries the fields and the choices; then the answer lands.
  const askDelivery = vi.fn()
  let states: States = {}
  let root: Root | undefined

  const show = async (next: States, over: Partial<CheckoutFormProps> = {}) => {
    states = next
    hook.mockImplementation(((action: unknown) => {
      if (action === lookupDeliveryPin) return [states.lookup ?? null, askDelivery, false]
      if (action === startPayment) return [states.payment ?? null, dispatch, states.paying ?? false]
      if (action === confirmPayment) return [states.confirm ?? null, vi.fn(), false]
      throw new Error("an action the form does not have")
    }) as never)
    await act(async () => root!.render(<CheckoutForm {...props} {...over} />))
  }

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    askDelivery.mockClear()
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root?.unmount())
    root = undefined
    document.body.replaceChildren()
  })

  const form = () => document.querySelector("form")!
  const input = (name: string) => form().elements.namedItem(name) as HTMLInputElement
  const stateField = () => form().elements.namedItem("province") as HTMLSelectElement
  const radio = (name: string, value: string) =>
    form().querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!
  const TYPED = ["phone", "first_name", "last_name", "postal_code", "city"]
  const STREET = ["address_1", "address_2", "landmark"]

  const refused: PaymentState = {
    ok: false,
    code: "invalid_address",
    message: "Fix 2 things to continue",
    errors: { city: "Enter the city or district.", province: "Choose a state." },
    fields: {
      ...EMPTY_ADDRESS,
      // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
      email: "asha@example.com",
      phone: "9876543210",
      postal_code: "700029",
    },
  }

  it("holds every contact and address field read-only, still in the form and focusable, and gives them back with the answer", async () => {
    const over = {
      defaults: {
        ...props.defaults,
        phone: "9876543210",
        postal_code: "700029",
        province: "in-wb",
      },
    }
    await show({}, over)
    await show({ paying: true }, over)

    for (const name of [...TYPED, ...STREET]) {
      expect(input(name).readOnly, name).toBe(true)
      expect(input(name).disabled, name).toBe(false)
    }
    // A select has no read-only of its own: it says so, and a choice made goes back.
    expect(stateField().getAttribute("aria-readonly")).toBe("true")
    expect(stateField().disabled).toBe(false)
    await act(async () => setValue(stateField(), "in-od"))
    expect(stateField().value).toBe("in-wb")
    const keep = input("save_address")
    expect(keep.getAttribute("aria-readonly")).toBe("true")
    await act(async () => keep.click())
    expect(keep.checked).toBe(true)
    expect(askDelivery).not.toHaveBeenCalled()

    await show({ payment: refused }, over)
    for (const name of [...TYPED, ...STREET]) expect(input(name).readOnly, name).toBe(false)
    expect(stateField().hasAttribute("aria-readonly")).toBe(false)
    await act(async () => setValue(stateField(), "in-od"))
    expect(stateField().value).toBe("in-od")
    await act(async () => keep.click())
    expect(keep.checked).toBe(false)
  })

  it("asks for no PIN's dates while Pay waits: a saved address and cash on delivery keep the choice that was sent", async () => {
    const over = {
      account: {
        name: "Priya Sen",
        email: "priya@example.com",
        saved: [
          {
            id: "caddr_1",
            name: "Priya Sen",
            line: "12 Lake Road, Kolkata, West Bengal 700029",
            pincode: "700029",
          },
          {
            id: "caddr_2",
            name: "Ananya Sen",
            line: "22 Station Road, Bolpur, West Bengal 731204",
            pincode: "731204",
          },
        ],
        chosen: "caddr_1",
      },
    }
    await show({ lookup: served, paying: true }, over)

    await act(async () => radio("address_id", "caddr_2").click())
    expect(radio("address_id", "caddr_1").checked).toBe(true)
    await act(async () => radio("payment_mode", "cod").click())
    expect(radio("payment_mode", "razorpay").checked).toBe(true)
    // The radio itself goes with the form: the old store sent a hidden copy of it as well.
    expect(new FormData(form()).get("payment_mode")).toBe("razorpay")
    expect(askDelivery).not.toHaveBeenCalled()

    // Once the answer is in, a choice asks again.
    await show(
      {
        lookup: served,
        // @ts-expect-error ADR 0095: the refusal names an email the form keeps no field for, so it isn't narrowed
        payment: { ...refused, errors: { phone: "Enter a 10-digit mobile number." } },
      },
      over
    )
    await act(async () => radio("address_id", "caddr_2").click())
    expect(radio("address_id", "caddr_2").checked).toBe(true)
    expect(askDelivery).toHaveBeenCalledTimes(1)
    expect(Object.fromEntries(askDelivery.mock.calls[0]![0] as FormData)).toEqual({
      postal_code: "731204",
      provider: "razorpay",
    })
  })

  it("fills nothing from a PIN's answer that lands while Pay waits, so the refusal's city and state are the fields' own", async () => {
    const over = { defaults: { ...props.defaults, postal_code: "700029" } }
    await show({}, over)
    // The PIN was asked for before the press, and its answer lands while Pay waits.
    await show({ paying: true, lookup: served }, over)
    expect(input("city").value).toBe("")
    expect(stateField().value).toBe("")

    await show({ lookup: served, payment: refused }, over)
    expect(input("city").value).toBe("")
    expect(input("city").getAttribute("aria-invalid")).toBe("true")
    expect(stateField().value).toBe("")
    expect(stateField().getAttribute("aria-invalid")).toBe("true")
    expect(form().textContent).toContain("Enter the city or district.")
    expect(form().textContent).not.toContain("City and state filled in")
  })
})

describe("CheckoutForm when a PIN's lookup gets no answer", () => {
  // The PIN typed in a browser's DOM, its lookup's answer stubbed as the
  // other actions' are: the lookup runs as the shopper types, so its lost
  // answer shows the connection notice in the Delivery section and leaves
  // the focus in the PIN field, the PIN as typed (05 §7.7, ADR-330).
  const askDelivery = vi.fn()
  let root: Root | undefined

  const show = async (lookup: DeliveryLookupState) => {
    hook.mockImplementation(((action: unknown) => {
      if (action === lookupDeliveryPin) return [lookup, askDelivery, false]
      if (action === startPayment) return [null, dispatch, false]
      if (action === confirmPayment) return [null, vi.fn(), false]
      throw new Error("an action the form does not have")
    }) as never)
    await act(async () => root!.render(<CheckoutForm {...props} />))
  }

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    askDelivery.mockClear()
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root?.unmount())
    root = undefined
    document.body.replaceChildren()
  })

  it("shows the connection notice under Delivery, keeps the PIN and the focus in its field, and asks again for the next PIN", async () => {
    await show(null)
    const pin = document
      .querySelector("form")!
      .elements.namedItem("postal_code") as HTMLInputElement
    pin.focus()
    await act(async () => setValue(pin, "700029"))
    expect(askDelivery).toHaveBeenCalledTimes(1)

    await show({
      ok: false,
      code: "connection_failed",
      message: "Check your connection, then try again.",
      pincode: "700029",
    })
    const notice = document.querySelector<HTMLElement>('[data-slot="notice"]')!
    expect(notice.closest("section")?.querySelector("h2")?.textContent).toBe("Delivery")
    expect(notice.textContent).toBe(
      "We didn't hear back from the stall Check your connection, then try again."
    )
    expect(notice.hasAttribute("tabindex")).toBe(false)
    expect(document.activeElement).toBe(pin)
    expect(pin.value).toBe("700029")
    expect(document.body.textContent).not.toContain("Something went wrong")

    // Back online, the next PIN asks again.
    await act(async () => setValue(pin, "700019"))
    expect(askDelivery).toHaveBeenCalledTimes(2)
    expect(Object.fromEntries(askDelivery.mock.calls[1]![0] as FormData)).toEqual({
      postal_code: "700019",
      provider: "razorpay",
    })
  })

  it("clears the city and state an earlier PIN filled in when the next PIN's lookup gets no answer", async () => {
    await show(null)
    const form = document.querySelector("form")!
    const pin = form.elements.namedItem("postal_code") as HTMLInputElement
    const city = form.elements.namedItem("city") as HTMLInputElement
    const state = form.elements.namedItem("province") as HTMLSelectElement
    await act(async () => setValue(pin, "700029"))
    await show(served)
    expect(city.value).toBe("Kolkata")
    expect(state.value).toBe("in-wb")

    await act(async () => setValue(pin, "751001"))
    await show({
      ok: false,
      code: "rate_limited",
      message: "Too many tries. Wait a minute, then try again.",
      pincode: "751001",
    })

    expect(pin.value).toBe("751001")
    expect(city.value).toBe("")
    expect(state.value).toBe("")
  })
})

describe("CheckoutForm once Razorpay's Checkout returns paid", () => {
  // The form in a browser's DOM under the page's hold bar slot: Pay's answer
  // opens Checkout (stubbed), whose handler the test calls as Razorpay does
  // once the shopper has paid; the confirm's pending state and answer are
  // stubbed as the other actions' are.
  //
  // The store's own changes: the confirm is a server function the form calls itself
  // (finishPayment), not an action's state, so a case gives its answer, or its failure, to the
  // stub; Pay keeps both its labels and shows one (ADR 0095); the hold bar stays while the store
  // confirms (the design review's E3 and F3); the payment-confirming page takes the checkout's
  // place in the history, so Back never comes to a working Pay; and the words for a payment the
  // bag outgrew say it is refunded, and when (ADR 0138).
  const confirm = vi.fn()
  const replace = vi.fn()
  let states: States & { confirming?: boolean } = {}
  let root: Root | undefined

  // Pay's answer once it is accepted, so a case can read its hold.
  const started: Extract<PaymentState, { ok: true }> = {
    ok: true,
    // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
    fields: { ...EMPTY_ADDRESS, email: "asha@example.com", phone: "9876543210" },
    attempt: {
      id: "pa_1",
      seconds_left: 582,
      hold: "We're holding your pieces until 2:32 pm.",
    },
    // The store's own name for Razorpay's fields, which the window opens with.
    handoff: {
      key: "rzp_test_x",
      order_id: "order_1",
      amount: 134_900,
      currency: "INR",
      prefill: { name: "Asha Sen", email: "asha@example.com", contact: "+919876543210" },
    },
  }
  const signed = {
    razorpay_order_id: "order_1",
    razorpay_payment_id: "pay_1",
    razorpay_signature: "signature_1",
  }

  const show = async (next: typeof states) => {
    states = next
    hook.mockImplementation(((action: unknown) => {
      if (action === lookupDeliveryPin) return [states.lookup ?? null, vi.fn(), false]
      if (action === startPayment) return [states.payment ?? null, dispatch, states.paying ?? false]
      if (action === confirmPayment)
        return [states.confirm ?? null, confirm, states.confirming ?? false]
      throw new Error("an action the form does not have")
    }) as never)
    await act(async () => root!.render(<CheckoutForm {...props} />))
  }

  /** Razorpay calls Checkout's handler with the signed fields once the shopper has paid. */
  const payInCheckout = async () => {
    // The store's own window takes the handler third, after the hold's seconds (ADR 0137).
    const [, , paid] = vi.mocked(openRazorpayCheckout).mock.lastCall!
    await act(async () => paid(signed))
  }
  /** The words a button shows: its label, or its progressive form while it waits. */
  const shownWords = (button: HTMLButtonElement) =>
    [...button.querySelectorAll(":scope > span > span")]
      .filter((cell) => !cell.classList.contains("invisible"))
      .map((cell) => cell.textContent)

  const pay = () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!
  const holdBar = () => document.querySelector("[data-hold-bar]")
  let endConfirm: (step: "changed" | "unconfirmed") => void = () => {}

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    confirm.mockClear()
    replace.mockClear()
    vi.mocked(openRazorpayCheckout).mockReset()
    // The store's own: the form opens the window once Razorpay's script is here.
    vi.mocked(loadRazorpay).mockResolvedValue(true)
    // The confirm stays out until a case answers it, or the case ends: React holds every later
    // action of the file behind a transition that never ends.
    vi.mocked(finishPayment)
      .mockReset()
      .mockReturnValue(new Promise((resolve) => (endConfirm = resolve)))
    vi.spyOn(window.location, "replace").mockImplementation(replace)
    const slot = document.createElement("div")
    slot.id = HOLD_BAR_SLOT
    const container = document.createElement("div")
    document.body.append(slot, container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => endConfirm("unconfirmed"))
    await act(async () => root?.unmount())
    root = undefined
    document.body.replaceChildren()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  // The design review's E3 and F3: the bar stays while the store confirms, so nothing moves under
  // the shopper, and Pay is turned off with aria-disabled, so it keeps the focus.
  it("says Confirming payment, busy with the spinner and turned off, and keeps the hold bar while the store confirms the payment", async () => {
    await show({ payment: started })
    expect(openRazorpayCheckout).toHaveBeenCalledTimes(1)
    expect(holdBar()?.textContent).toContain("9:42")
    // The button holds both its labels, and the way to pay chosen shows one (ADR 0095).
    expect(pay().textContent).toContain("Pay ₹1,349")

    // The store's own confirm: the attempt's id and the signed fields go to finishPayment.
    await payInCheckout()
    expect(finishPayment).toHaveBeenCalledTimes(1)
    expect(finishPayment).toHaveBeenCalledWith("pa_1", signed)
    await show({ payment: started })

    expect(shownWords(pay())).toEqual(["Confirming payment"])
    expect(pay().getAttribute("aria-busy")).toBe("true")
    expect(pay().querySelector('svg[data-slot="spinner"]')).not.toBeNull()
    expect(pay().getAttribute("aria-disabled")).toBe("true")
    expect(pay().disabled).toBe(false)
    expect(holdBar()?.textContent).toContain("9:42")
    expect(document.body.textContent).toContain("We're holding your pieces")
    // What was paid for stays as it was sent.
    const phone = document.querySelector("form")!.elements.namedItem("phone") as HTMLInputElement
    expect(phone.readOnly).toBe(true)
    expect(replace).not.toHaveBeenCalled()
  })

  it("goes to the payment-confirming state once the confirm runs past its wait, never to an error", async () => {
    await show({ payment: started })
    await payInCheckout()
    await show({ payment: started })

    await act(async () => vi.advanceTimersByTime(9_999))
    expect(replace).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTime(1))
    expect(replace).toHaveBeenCalledWith("/order/confirmed/pending?attempt=pa_1")
    expect(shownWords(pay())).toEqual(["Confirming payment"])
    expect(document.querySelector('[data-slot="notice"]')).toBeNull()
  })

  it("keeps saying Confirming payment while a confirm that got no answer waits for the connection, then goes to the payment-confirming state", async () => {
    await show({ payment: started })
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    vi.mocked(finishPayment).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await payInCheckout()
    await show({ payment: started })

    expect(shownWords(pay())).toEqual(["Confirming payment"])
    expect(pay().getAttribute("aria-busy")).toBe("true")
    expect(holdBar()?.textContent).toContain("9:42")
    expect(document.querySelector('[data-slot="notice"]')).toBeNull()
    expect(replace).not.toHaveBeenCalled()

    online.mockReturnValue(true)
    await act(async () => window.dispatchEvent(new Event("online")))
    expect(replace).toHaveBeenCalledWith("/order/confirmed/pending?attempt=pa_1")
  })

  it("goes to the payment-confirming state when the confirm meets a page left open across a deploy, never to the stale-action notice", async () => {
    await show({ payment: started })
    vi.mocked(finishPayment).mockRejectedValueOnce(new UnrecognizedActionError("a stale id"))
    await payInCheckout()
    await show({ payment: started })

    expect(document.querySelector('[data-slot="notice"]')).toBeNull()
    expect(document.body.textContent).not.toContain(STALE_ACTION_MESSAGE)
    expect(shownWords(pay())).toEqual(["Confirming payment"])
    expect(pay().getAttribute("aria-busy")).toBe("true")
    expect(holdBar()?.textContent).toContain("9:42")
    expect(replace).toHaveBeenCalledWith("/order/confirmed/pending?attempt=pa_1")
  })

  // The old store's "never shows a confirm that got no answer as a failure: the payment may have
  // reached the store", which read the old confirm's state: here the confirm's request fails.
  it("never shows a confirm that got no answer as a failure: the payment may have reached the store", async () => {
    await show({ payment: started })
    vi.mocked(finishPayment).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await payInCheckout()
    await show({ payment: started })
    expect(document.body.textContent).not.toContain("hear back")
    expect(document.querySelector('[data-slot="notice"]')).toBeNull()
  })

  // The store's own: the confirm answers that the attempt still settles (ADR 0138).
  it("goes to the payment-confirming state at once when the confirm answers that the payment isn't confirmed yet", async () => {
    vi.mocked(finishPayment).mockResolvedValue("unconfirmed")
    await show({ payment: started })
    await payInCheckout()
    await show({ payment: started })
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith("/order/confirmed/pending?attempt=pa_1")
    expect(shownWords(pay())).toEqual(["Confirming payment"])
    expect(pay().getAttribute("aria-disabled")).toBe("true")
    expect(document.querySelector('[data-slot="notice"]')).toBeNull()
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(replace).toHaveBeenCalledTimes(1)
  })

  // The store's own: an error the server threw still reaches the checkout's error page.
  it("lets an error the server threw through, to the checkout's error page", async () => {
    const thrown = new Error("An error occurred in the Server Components render.")
    vi.mocked(finishPayment).mockRejectedValueOnce(thrown)
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    await show({ payment: started })
    await expect(payInCheckout()).rejects.toBe(thrown)
    expect(replace).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it("gives Pay back once the confirm answers that the bag changed, and a fresh Pay's hold shows again", async () => {
    // The store's own confirm answers "changed", and the form says the payment is refunded.
    vi.mocked(finishPayment).mockResolvedValue("changed")
    await show({ payment: started })
    await payInCheckout()
    await show({ payment: started })
    expect(pay().textContent).toContain("Pay ₹1,349")
    expect(pay().hasAttribute("aria-busy")).toBe(false)
    expect(document.body.textContent).toContain(
      "Your bag changed while you paid, so we're refunding that payment. It reaches your account within 5 to 7 working days. Check your bag, then pay again."
    )
    // The paid attempt's hold is over.
    expect(holdBar()).toBeNull()

    await act(async () => vi.advanceTimersByTime(10_000))
    expect(replace).not.toHaveBeenCalled()

    // The next Pay is a fresh attempt, with its own hold.
    await show({ payment: { ...started, attempt: { ...started.attempt, id: "pa_2" } } })
    expect(holdBar()?.textContent).toContain("9:42")
  })

  // The store's own: the words that give Pay back take the focus to it, turned on again.
  it("puts the focus on Pay once the confirm answers that the bag changed", async () => {
    vi.mocked(finishPayment).mockResolvedValue("changed")
    await show({ payment: started })
    await payInCheckout()
    await show({ payment: started })
    expect(document.activeElement).toBe(pay())
    expect(pay().hasAttribute("aria-disabled")).toBe(false)
  })

  // The store's own (ADR 0194): the words stand under Pay, below a laptop's screen, and money is going
  // back. The focus stays on Pay, so they are scrolled into view, and Pay is described by them.
  it("brings the words that the bag changed into view as a warning, and Pay is described by them", async () => {
    const intoView = vi.spyOn(Element.prototype, "scrollIntoView")
    vi.mocked(finishPayment).mockResolvedValue("changed")
    await show({ payment: started })
    await payInCheckout()
    await show({ payment: started })

    const words = document.getElementById(pay().getAttribute("aria-describedby") ?? "")
    expect(words?.textContent).toMatch(/^Your bag changed while you paid, so we're refunding/)
    expect(words?.closest('[data-slot="notice"]')?.className).toContain("bg-haldi-soft")
    // In the region that was there before the words, so a screen reader hears them.
    const region = words?.closest('[role="status"]')
    expect(region?.getAttribute("aria-atomic")).toBe("true")
    expect(intoView).toHaveBeenCalledWith({ block: "nearest" })
    expect(region?.contains(intoView.mock.contexts.at(-1) as Node)).toBe(true)
    expect(document.activeElement).toBe(pay())
  })

  // The store's own: the shopper has paid, so the count stops and warns of nothing, and the bar
  // stays, so nothing moves under Pay (ADR 0138).
  it("stops the hold's count once the window hands back a payment, keeping the bar", async () => {
    await show({ payment: started })
    await payInCheckout()
    await show({ payment: started })
    await act(async () => vi.advanceTimersByTime(5_000))
    expect(holdBar()?.textContent).toContain("9:42")
    expect(document.querySelector('[data-hold] [role="alert"]')?.textContent).toBe("")
  })
})

describe("CheckoutForm once Pay's answer lands", () => {
  // The form in a browser's DOM with its Pay as React runs a form's action:
  // the answer lands in the commit that resets the form to what it echoes.
  let root: Root | undefined

  beforeEach(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const actual = await vi.importActual<typeof import("@/lib/action-state")>("@/lib/action-state")
    hook.mockImplementation(((action: unknown, _initial: unknown, onFailure: never) => {
      if (action === lookupDeliveryPin) return [served, vi.fn(), false]
      if (action === startPayment)
        return actual.useGuardedActionState(startPayment, null, onFailure)
      if (action === confirmPayment) return [null, vi.fn(), false]
      throw new Error("an action the form does not have")
    }) as never)
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root?.unmount())
    root = undefined
    document.body.replaceChildren()
  })

  const form = () => document.querySelector("form")!
  const radio = (name: string, value: string) =>
    form().querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!

  it("keeps the address, the Save box and cash on delivery as chosen after a Place order that got no answer", async () => {
    vi.mocked(startPayment).mockRejectedValue(new TypeError("Failed to fetch"))
    const over = {
      defaults: { ...saved },
      account: {
        name: "Asha Sen",
        email: "asha@example.com",
        saved: [
          {
            id: "caddr_1",
            name: "Asha Sen",
            line: "12 Lake Road, Kolkata, West Bengal 700029",
            pincode: "700029",
          },
        ],
        chosen: "caddr_1",
      },
    }
    await act(async () => root!.render(<CheckoutForm {...props} {...over} />))

    await act(async () => radio("address_id", "").click())
    const keep = form().elements.namedItem("save_address") as HTMLInputElement
    await act(async () => keep.click())
    await act(async () => radio("payment_mode", "cod").click())
    // The button holds both labels, and the way to pay chosen shows one (ADR 0095, ADR 0097).
    const place = form().querySelector<HTMLButtonElement>('button[type="submit"]')!
    await act(async () => place.click())

    expect(form().textContent).toContain("We didn't hear back from the stall")
    expect(radio("address_id", "").checked).toBe(true)
    expect(radio("address_id", "caddr_1").checked).toBe(false)
    expect(keep.checked).toBe(false)
    expect(radio("payment_mode", "cod").checked).toBe(true)
    expect(radio("payment_mode", "razorpay").checked).toBe(false)
    expect(Object.fromEntries(new FormData(form()))).toMatchObject({
      address_id: "",
      payment_mode: "cod",
    })
    expect(new FormData(form()).has("save_address")).toBe(false)
  })
})

// The store's own (ADR 0194): a bag that comes to nought, as when one promotion gives the pieces and
// another the delivery.
describe("a bag that can't be ordered", () => {
  it("says why in place of the ways to pay and their button, when the store knows", () => {
    const why = "Nothing is left to pay for this bag."

    const html = render({}, { labels: null, noOrder: why })

    expect(html).toContain(why)
    expect(html).not.toContain("Pay ₹")
    expect(render({}, { labels: null })).toContain(
      "We can&#x27;t take an order for this bag just now."
    )
  })

  // As when the third unpaid hold of the hour runs out on another device, for a bag that cash can't pay for
  // (ADR 0204): the press takes its own button away.
  it("gets the focus on why, for each way to pay, after the press that found it out", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const show = async (payment: PaymentState, over: Partial<CheckoutFormProps>) => {
      hook.mockImplementation(((action: unknown) =>
        action === startPayment ? [payment, dispatch, false] : [null, dispatch, false]) as never)
      await act(async () => root.render(<CheckoutForm {...props} {...over} />))
    }
    const online = "You can pay online again from 8:05 pm."
    const noCash = "Cash on delivery is for orders up to ₹5,000."

    await show(null, {})
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.focus()
    const refused = { ok: false, code: "rate_limited", message: online, fields: saved } as const
    await show(refused, { labels: null, noOrder: online, noCash })
    expect(document.activeElement?.textContent).toBe(`${online} ${noCash}`)

    await act(async () => root.unmount())
    container.remove()
  })
})
