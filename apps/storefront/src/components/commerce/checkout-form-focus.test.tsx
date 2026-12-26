// @vitest-environment happy-dom
import { act, startTransition, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { lookupDeliveryPin, startPayment, type DeliveryLookupState } from "@/lib/actions/checkout"
import { EMPTY_ADDRESS_VALUES } from "@/lib/addresses"
import type { DeliveryLookupAnswer } from "@/lib/checkout"

import { CheckoutForm } from "./checkout-form"

// Where the focus is once neither way to pay is open (ADR 0204), while paying online is closed and a cash
// press was refused: on the reasons as the press's answer, and where the shopper has it from then on. The
// form runs its actions as React does, and the test answers them as the store would. in-view.spec.ts has
// the page beside the focus, but for a refusal that never stood under the button before the reasons did.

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
    PauseIcon: icon,
    TriangleAlertIcon: icon,
    TruckIcon: icon,
  }
})
vi.mock("@/lib/actions/checkout", () => ({ lookupDeliveryPin: vi.fn(), startPayment: vi.fn() }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const CLOSED = "We can hold pieces for you 3 times an hour while you pay."
const NO_CASH = "Cash on delivery isn't available at this PIN code."

/** A PIN code's answer for the bag, with cash on delivery offered there or not. */
const answered = (pincode: string, offered: boolean): DeliveryLookupAnswer => ({
  ...{ ok: true, pincode, state_code: "in-wb", district: "Kolkata", serviceable: true },
  delivery: { tone: "success", text: "We deliver there.", note: "We deliver there." },
  cod: offered ? { offered, reason: null } : { offered, reason: NO_CASH },
  ...(offered ? {} : { codAlone: NO_CASH }),
})

/** The checkout as the server draws it, while paying online is closed, or open with null. */
const checkout = (onlineClosed: string | null = CLOSED, cashThere = true) => (
  <CheckoutForm
    defaults={{ ...EMPTY_ADDRESS_VALUES, phone: "9876543210", postal_code: "700029" }}
    finished={{ contact: null, address: null }}
    initialLookup={answered("700029", cashThere)}
    states={[{ code: "in-wb", name: "West Bengal" }]}
    account={{ name: "Asha Sen", email: "asha@example.com", saved: [], chosen: null }}
    labels={{ pay: "Pay ₹1,199", place: "Place order" }}
    delivery={{ name: "Standard delivery", fee: "₹99" }}
    choices={{
      online: "A secure payment window opens over this page.",
      onlineClosed,
      cod: "Pay ₹1,199 in cash when the parcel comes.",
      codFee: "No extra fee",
    }}
    codBeforePin="Enter your PIN code to see if cash on delivery is available."
    pauseNotice={null}
    agreement={null}
    turnstile={null}
  />
)

let root: Root
/** Answers the PIN code's lookup that waits the longest. */
let answerLookup: ((answer: DeliveryLookupState) => Promise<void>)[] = []

const form = () => document.querySelector("form")!
const field = (name: string) =>
  form().querySelector<HTMLInputElement>(`input:not([type=radio])[name="${name}"]`)!
const reasons = () =>
  [...document.querySelectorAll("p")].find((one) => one.textContent === `${CLOSED} ${NO_CASH}`)

/** Sets a field's value as the browser does when the shopper types, so React hears it. */
function setValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

/** Sends the form by its button, which the focus isn't on, as Enter in a field does. */
const press = () =>
  act(async () => form().requestSubmit(form().querySelector<HTMLElement>("[type=submit]")))

/** A cash press, sent from the number's field with Enter, which the store refuses for the moved total. */
async function refusedPress() {
  await act(async () => field("phone").focus())
  await press()
  expect(form().textContent).toContain("Your total is now ₹1,199.")
}

beforeEach(async () => {
  answerLookup = []
  vi.mocked(lookupDeliveryPin).mockImplementation(
    () =>
      new Promise((resolve) => {
        answerLookup.push(async (answer) => act(async () => resolve(answer)))
      })
  )
  vi.mocked(startPayment).mockImplementation(async () => ({
    ok: false,
    code: "total_changed",
    message: "Your total is now ₹1,199. Check it, then press Place order again.",
    fields: { ...EMPTY_ADDRESS_VALUES, phone: "9876543210", postal_code: "700029" },
  }))
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(checkout()))
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

describe("CheckoutForm once a cash press was refused while paying online is closed", () => {
  it("puts the focus on the reasons when the lookup after the press closes cash too", async () => {
    await refusedPress()
    await answerLookup[0]!(answered("700029", false))
    expect(document.activeElement).toBe(reasons())
  })

  it("puts it there after a press that got no answer, whose own words had the focus", async () => {
    vi.mocked(startPayment).mockRejectedValue(new TypeError("Failed to fetch"))
    await press()
    expect(document.activeElement?.textContent).toContain("We didn't hear back from the stall")
    await answerLookup[0]!(answered("700029", false))
    expect(document.activeElement).toBe(reasons())
  })

  it("leaves it in the PIN code's field when the PIN code typed there closes cash", async () => {
    await refusedPress()
    await answerLookup[0]!(answered("700029", true))
    await act(async () => field("postal_code").focus())
    await act(async () => setValue(field("postal_code"), "781001"))
    await answerLookup[1]!(answered("781001", false))
    expect(reasons()).toBeDefined()
    expect(document.activeElement).toBe(field("postal_code"))
  })

  it("takes it nowhere once the shopper has been at a field and left it, while the lookup after the press runs", async () => {
    await refusedPress()
    await act(async () => field("first_name").focus())
    await act(async () => field("first_name").blur())
    await answerLookup[0]!(answered("700029", false))
    expect(reasons()).toBeDefined()
    expect(document.activeElement).toBe(document.body)
  })

  it("takes it nowhere once the shopper has changed a field that never had it", async () => {
    await refusedPress()
    await answerLookup[0]!(answered("700029", true))
    await act(async () => field("phone").blur())
    await act(async () => setValue(field("postal_code"), "781001"))
    await answerLookup[1]!(answered("781001", false))
    expect(reasons()).toBeDefined()
    expect(document.activeElement).toBe(document.body)
  })

  it("leaves it in the PIN code's field when the words of a press that got no answer come back", async () => {
    vi.mocked(startPayment).mockRejectedValue(new TypeError("Failed to fetch"))
    await press()
    await answerLookup[0]!(answered("700029", false))
    await act(async () => field("postal_code").focus())
    await act(async () => setValue(field("postal_code"), "70002"))
    expect(form().textContent).toContain("We didn't hear back from the stall")
    expect(document.activeElement).toBe(field("postal_code"))
  })
})

describe("CheckoutForm once a press of Pay left no way to pay", () => {
  it("moves neither the page nor the focus while the shopper types another PIN code", async () => {
    await act(async () => root.unmount())
    root = createRoot(document.body.firstElementChild!)
    await act(async () => root.render(checkout(null, false)))
    // The refusal comes with the page drawn again, as the store sends the two.
    vi.mocked(startPayment).mockImplementation(async () => {
      startTransition(() => root.render(checkout(CLOSED, false)))
      const fields = { ...EMPTY_ADDRESS_VALUES, phone: "9876543210", postal_code: "700029" }
      return { ok: false, code: "unpaid_limit", message: "Try again later.", fields }
    })
    await press()
    expect(document.activeElement).toBe(reasons())

    const moved = vi.spyOn(HTMLElement.prototype, "scrollIntoView")
    await act(async () => field("postal_code").focus())
    await act(async () => setValue(field("postal_code"), "70002"))
    expect(form().textContent).toContain("Try again later.")
    await act(async () => setValue(field("postal_code"), "700028"))
    await answerLookup[0]!(answered("700028", true))
    expect(form().textContent).toContain("Try again later.")
    expect(moved).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field("postal_code"))
  })
})
