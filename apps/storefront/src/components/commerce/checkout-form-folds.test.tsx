// @vitest-environment happy-dom
import { act, useState, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useGuardedActionState } from "@/lib/action-state"
import {
  // @ts-expect-error slice 60: the store confirms no payment of its own yet
  confirmPayment,
  // @ts-expect-error slice 40: the checkout looks up no PIN yet
  lookupDeliveryPin,
  startPayment,
  type PaymentState,
} from "@/lib/actions/checkout"
import {
  // @ts-expect-error slice 58: the store holds no pieces yet
  HOLD_BAR,
  // @ts-expect-error slice 58: the store holds no pieces yet
  HOLD_WARNINGS,
  // @ts-expect-error slice 60: the online card names no ways to pay online yet
  ONLINE_METHODS,
  // @ts-expect-error slice 58: the store holds no pieces yet
  holdEnded,
  // @ts-expect-error slice 40: the checkout looks up no PIN yet
  type DeliveryLookupAnswer,
  type FinishedSections,
} from "@/lib/checkout"

import {
  EMPTY_ADDRESS_VALUES as EMPTY_ADDRESS,
  type AddressValues as AddressDefaults,
} from "@/lib/addresses"

import { CheckoutForm, type CheckoutFormProps } from "./checkout-form"

// The phone's finished sections in a browser's DOM (the Finished section of
// the glossary; ADR-172, ADR-337): the shopper types into the checkout
// form, presses Pay, and the store's answers arrive as its actions would
// send them, the PIN lookup's from a stubbed directory and Pay's as the test
// gives them, with the bag's words the page hands the form after each
// press. The test reads which sections a phone shows folded into cards,
// which fields it hides, and where the focus is. Hidden below 768px is the
// `max-md:hidden` class, which happy-dom does not apply, so the test reads
// the class as a phone's stylesheet would.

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
vi.mock("@/lib/actions/checkout", () => ({
  lookupDeliveryPin: vi.fn(),
  startPayment: vi.fn(),
  confirmPayment: vi.fn(),
}))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
}))
vi.mock("@/components/commerce/razorpay-window", () => ({
  // Checkout opens over the page and stays open: the test never closes it.
  openRazorpay: vi.fn(),
  loadRazorpay: vi.fn(async () => true),
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** The PIN route's answers, as the lookup action writes them for this bag. */
const DIRECTORY: Readonly<Record<string, DeliveryLookupAnswer>> = {
  "794001": {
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
  },
  "700029": {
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
  },
}

const ADDRESS: AddressDefaults = {
  ...EMPTY_ADDRESS,
  // @ts-expect-error ADR 0095: the form keeps no email, since the account's is text
  email: "asha@example.com",
  phone: "9876543210",
  first_name: "Asha",
  last_name: "Sen",
  address_1: "4 Hill Road",
  address_2: "Main Bazar",
}
const CONTACT = ["asha@example.com", "+91 98765 43210"]
const TURA = "Asha Sen, 4 Hill Road, Main Bazar, Tura, Meghalaya 794001"
const KOLKATA = "Asha Sen, 4 Hill Road, Main Bazar, Kolkata, West Bengal 700029"

const props: CheckoutFormProps = {
  defaults: ADDRESS,
  finished: { contact: null, address: null },
  states: [
    { code: "in-ml", name: "Meghalaya" },
    { code: "in-wb", name: "West Bengal" },
  ],
  labels: {
    pay: "Pay ₹1,349",
    place: "Place order",
    // @ts-expect-error slice 58: the store holds no pieces yet
    payNote: "When you press Pay, we hold these pieces for you for 10 minutes.",
    placeNote: "By placing this order you agree to the terms of sale and the returns policy.",
    placeUnanswered: "If you pressed Place order, look in Your orders before you try again.",
  },
  total: "₹1,349",
  delivery: { name: "Standard delivery", fee: "₹99" },
  choices: {
    online: "A secure payment window opens over this page.",
    methods: ONLINE_METHODS,
    cod: "Pay ₹1,349 in cash when the parcel comes.",
    codFee: "No extra fee",
  },
  turnstile: { siteKey: "1x00000000000000000000AA", action: "cod_placement" },
  hold: { warnings: HOLD_WARNINGS, bar: HOLD_BAR, bagHref: "/bag" },
  returned: null,
  initialLookup: null,
  redirectMode: false,
  codBeforePin: "Enter your PIN code to see if cash on delivery is available.",
  pauseNotice: null,
  account: { name: "Asha Sen", email: "asha@example.com", saved: [], chosen: null },
}

/** Pay's presses as the form sent them, and how the store answers the next. */
const presses: FormData[] = []
let payAnswer: (sent: FormData) => PaymentState = () => null

/** The form's three actions, each with its own state as useActionState keeps it. */
function useStubbedActionState(action: unknown, initial: unknown) {
  const [state, setState] = useState(initial)
  if (action === lookupDeliveryPin) {
    const ask = (data: FormData) => {
      const answer = DIRECTORY[String(data.get("postal_code"))] ?? null
      queueMicrotask(() => setState(answer))
    }
    return [state, ask, false]
  }
  if (action === startPayment) {
    const press = (data: FormData) => {
      presses.push(data)
      const answer = payAnswer(data)
      queueMicrotask(() => setState(answer))
    }
    return [state, press, false]
  }
  if (action === confirmPayment) return [state, () => {}, false]
  throw new Error("an action the form does not have")
}

let root: Root
/** What the page handed the form as it opened: the bag's details and its saved PIN's answer. */
let opened: Partial<CheckoutFormProps> = {}
const show = (finished: FinishedSections) =>
  root.render(<CheckoutForm {...props} {...opened} finished={finished} />)

/** Opens the checkout as the page renders it for the bag. */
async function open(page: Partial<CheckoutFormProps> = {}) {
  opened = page
  await act(async () => show(page.finished ?? props.finished))
}

beforeEach(() => {
  vi.mocked(useGuardedActionState).mockImplementation(useStubbedActionState as never)
  presses.length = 0
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

const field = (name: string) =>
  document.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!
/** The cards a phone shows for its folded sections, by their labels. */
const cards = () =>
  Array.from(document.querySelectorAll("h2"))
    .filter((heading) => heading.closest(".md\\:hidden"))
    .map((heading) => heading.textContent)
/** Whether a phone hides the field, inside a folded section. */
const hiddenOnPhone = (name: string) => field(name).closest(".max-md\\:hidden") !== null
/** The words of the folded card under the label. */
const cardWords = (label: string) =>
  Array.from(document.querySelectorAll("h2"))
    .find((heading) => heading.textContent === label && heading.closest(".md\\:hidden"))
    ?.parentElement?.querySelector("p")?.textContent

/** Sets a field's value as the browser does when the shopper types, so React hears it. */
function setValue(input: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(prototype.prototype, "value")!.set!.call(input, value)
  input.dispatchEvent(
    new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })
  )
}

/** Focuses the field, clears it and types the text a character at a time, letting each answer land. */
async function type(name: string, text: string) {
  const input = field(name) as HTMLInputElement
  await act(async () => input.focus())
  await act(async () => setValue(input, ""))
  for (let end = 1; end <= text.length; end++) {
    await act(async () => setValue(input, text.slice(0, end)))
  }
}

/** Presses Pay, which the store answers, the page reading what the bag then holds. */
async function pay(answer: (sent: FormData) => PaymentState, finished: FinishedSections) {
  payAnswer = answer
  // ADR 0097: the button holds both labels, and the chosen way to pay shows one (ADR 0095).
  const button = Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.type === "submit"
  )!
  await act(async () => {
    button.click()
    show(finished)
  })
}

const sentFields = (sent: FormData) =>
  Object.fromEntries(
    Object.keys(EMPTY_ADDRESS).map((name) => [name, String(sent.get(name) ?? "")])
  ) as AddressDefaults

/** The attempt start's refusal for a PIN no courier serves for this way of paying. */
const unserviceable = (sent: FormData): PaymentState => ({
  ok: false,
  // @ts-expect-error slice 40: Pay refuses no PIN yet
  code: "unserviceable_pincode",
  message: "We can't deliver to this PIN code if you pay this way.",
  fields: sentFields(sent),
})
const accepted = (sent: FormData): PaymentState => ({
  ok: true,
  fields: sentFields(sent),
  // @ts-expect-error slice 58: the store holds no pieces yet
  attempt: {
    id: "pa_1",
    seconds_left: 582,
    hold: "We're holding your pieces until 2:32 pm.",
    amount: "₹1,349",
    ended: holdEnded("asha@example.com"),
  },
  razorpay: {
    name: "ArtisanKatha",
    key: "rzp_test_1",
    order_id: "order_1",
    amount: 134900,
    currency: "INR",
    prefill: { name: "Asha Sen", email: "asha@example.com", contact: "+919876543210" },
  } as never,
  return_path: "/checkout/razorpay-return?attempt=pa_1",
  confirming_path: "/order/confirming/pa_1",
})

describe("CheckoutForm on a phone: when a finished section folds", () => {
  it.skip("slice 40: keeps a refused address open while the shopper types a served PIN, with the focus in the field, and folds it on the next accepted Pay", async () => {
    await open()
    await type("postal_code", "794001")
    expect(field("city").value).toBe("Tura")

    // Pay saves the details in the bag and the store refuses the PIN.
    await pay(unserviceable, { contact: CONTACT, address: TURA })
    expect(document.body.textContent).toContain(
      "We can't deliver to this PIN code if you pay this way."
    )
    expect(cards()).not.toContain("Deliver to")

    // The shopper corrects the PIN, and the store serves it.
    await type("postal_code", "700029")
    expect(document.body.textContent).toContain(
      "We deliver to 700029. Your order leaves by Monday 5 October"
    )
    expect(cards()).not.toContain("Deliver to")
    expect(hiddenOnPhone("postal_code")).toBe(false)
    expect(document.activeElement).toBe(field("postal_code"))
    expect(field("postal_code").value).toBe("700029")

    // The next press is accepted: the section folds, saying the new address.
    await pay(accepted, { contact: CONTACT, address: KOLKATA })
    expect(presses.at(-1)?.get("postal_code")).toBe("700029")
    expect(cards()).toEqual(["Contact", "Deliver to"])
    expect(cardWords("Deliver to")).toBe(KOLKATA)
    expect(hiddenOnPhone("postal_code")).toBe(true)
  })

  it("folds nothing on a refused press, though the bag now holds the details", async () => {
    await open()
    await type("postal_code", "700029")
    await pay(
      (sent) => ({
        ok: false,
        code: "payment_failed",
        message: "We couldn't start the payment just now. Try again in a moment.",
        fields: sentFields(sent),
      }),
      { contact: CONTACT, address: KOLKATA }
    )
    expect(cards()).toEqual([])
    expect(hiddenOnPhone("phone")).toBe(false)
    expect(hiddenOnPhone("postal_code")).toBe(false)
  })

  it.skip("slice 40: keeps a section opened with Change open through a refused press that saves new words, until an accepted one folds it", async () => {
    const saved = { contact: CONTACT, address: KOLKATA }
    await open({
      defaults: { ...ADDRESS, city: "Kolkata", province: "in-wb", postal_code: "700029" },
      finished: saved,
      // @ts-expect-error slice 40: the checkout looks up no PIN yet
      initialLookup: DIRECTORY["700029"],
    })
    expect(cards()).toEqual(["Contact", "Deliver to"])

    const change = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Change delivery address"
    )!
    await act(async () => change.click())
    expect(document.activeElement).toBe(field("first_name"))
    await type("postal_code", "794001")
    await pay(unserviceable, { contact: CONTACT, address: TURA })
    await type("postal_code", "700029")
    expect(cards()).toEqual(["Contact"])
    expect(document.activeElement).toBe(field("postal_code"))

    await pay(accepted, saved)
    expect(cards()).toEqual(["Contact", "Deliver to"])
    expect(cardWords("Deliver to")).toBe(KOLKATA)
  })
})
