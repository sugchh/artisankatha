// @vitest-environment happy-dom
import { Activity, act, type ComponentProps, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AddressForm } from "@/components/account/address-form"
import { CheckoutForm } from "@/components/commerce/checkout-form"
import { lookupAddressPin, saveAddress } from "@/lib/actions/addresses"
import { lookupDeliveryPin, startPayment } from "@/lib/actions/checkout"
import { EMPTY_ADDRESS_VALUES, addressValuesOf } from "@/lib/addresses"

// A form on a page that the shopper left and came back to, the store's own cases. Next.js keeps such a
// page in the document, hidden, inside React's <Activity>, and shows it again with its state: these cases
// hide a form and show it as Next.js does. It holds what was typed, and says nothing of a refusal that was
// given before. The forms run their actions as React does, and each case answers them as the store would.
// kept-forms.spec.ts has the pages in a browser, and who gets to see them.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    ClockIcon: icon,
    EyeIcon: icon,
    EyeOffIcon: icon,
    InfoIcon: icon,
    LockIcon: icon,
    PauseIcon: icon,
    TriangleAlertIcon: icon,
    TruckIcon: icon,
  }
})
vi.mock("next/link", () => ({ default: (props: ComponentProps<"a">) => <a {...props} /> }))
vi.mock("@/lib/actions/addresses", () => ({ lookupAddressPin: vi.fn(), saveAddress: vi.fn() }))
vi.mock("@/lib/actions/checkout", () => ({ lookupDeliveryPin: vi.fn(), startPayment: vi.fn() }))
vi.mock("@/components/commerce/razorpay-window", () => ({
  openRazorpay: vi.fn(),
  loadRazorpay: vi.fn(async () => true),
}))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// A form's reset puts a select back to its option with the `selected` attribute, which a browser writes for
// React as `defaultSelected` (HTML Standard, the option element). happy-dom has no such property.
Object.defineProperty(HTMLOptionElement.prototype, "defaultSelected", {
  get(this: HTMLOptionElement) {
    return this.hasAttribute("selected")
  },
  set(this: HTMLOptionElement, on: boolean) {
    this.toggleAttribute("selected", on)
  },
})

let root: Root
let page: ReactNode

const show = (mode: "visible" | "hidden") =>
  act(async () => root.render(<Activity mode={mode}>{page}</Activity>))

/** Opens the page that holds the form. */
async function open(form: ReactNode) {
  page = form
  await show("visible")
}

/** The shopper goes to another page by a link, and comes back by Back. */
async function leaveAndComeBack() {
  await show("hidden")
  await show("visible")
}

const form = () => document.querySelector("form")!
type Field = HTMLInputElement | HTMLSelectElement
const field = (name: string) =>
  form().querySelector<Field>(`select[name="${name}"], input:not([type=radio])[name="${name}"]`)!

/** Changes fields as the browser does when the shopper types into them or chooses, so React hears it. */
async function fill(typed: Readonly<Record<string, string>>) {
  for (const [name, value] of Object.entries(typed)) {
    const isSelect = field(name) instanceof HTMLSelectElement
    const { prototype } = isSelect ? HTMLSelectElement : HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field(name), value)
      field(name).dispatchEvent(new Event(isSelect ? "change" : "input", { bubbles: true }))
    })
  }
}

/** What the fields named hold. */
const held = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, field(name).value]))

const press = () =>
  act(async () => form().querySelector<HTMLButtonElement>("button[type=submit]")!.click())

/** What a shopper typed: another city than the PIN code's own, and no house yet. */
const TYPED = {
  phone: "9876543210",
  first_name: "Asha",
  last_name: "Sen",
  postal_code: "700029",
  city: "Ballygunge",
  province: "in-od",
  address_1: "Flat 4B",
  address_2: "12 Lake Road",
  landmark: "Opposite the lake",
}
const names = Object.keys(TYPED)
const STATES = [
  { code: "in-wb", name: "West Bengal" },
  { code: "in-od", name: "Odisha" },
]

beforeEach(() => {
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

describe("the checkout, left and shown again", () => {
  /** The checkout of a bag with no address, as the server draws it. */
  const checkout = (over: Partial<ComponentProps<typeof CheckoutForm>> = {}) => (
    <CheckoutForm
      defaults={{ ...EMPTY_ADDRESS_VALUES, first_name: "Test", last_name: "Shopper" }}
      finished={{ contact: null, address: null }}
      initialLookup={null}
      states={STATES}
      account={{ name: "Test Shopper", email: "asha@example.com", saved: [], chosen: null }}
      labels={{ pay: "Pay ₹1,199", place: "Place order" }}
      delivery={{ name: "Standard delivery", fee: "₹99" }}
      choices={{
        online: "A secure payment window opens over this page.",
        cod: "Pay ₹1,199 in cash when the parcel comes.",
        codFee: "No extra fee",
      }}
      codBeforePin="Enter your PIN code to see if cash on delivery is available."
      pauseNotice={null}
      agreement={null}
      turnstile={null}
      {...over}
    />
  )
  const REFUSAL = "Your total is now ₹1,199. Check it, then press Pay again."

  beforeEach(() => {
    vi.mocked(lookupDeliveryPin).mockImplementation(async (_previous, data) => ({
      ok: true,
      pincode: String(data.get("postal_code")),
      ...{ state_code: "in-wb", district: "Kolkata", serviceable: true },
      delivery: { tone: "success", text: "We deliver there.", note: "We deliver there." },
      cod: { offered: true, reason: null },
    }))
    vi.mocked(startPayment).mockImplementation(async (_previous, data) => ({
      ok: false,
      code: "total_changed",
      message: REFUSAL,
      fields: addressValuesOf(data),
    }))
  })

  it("holds every field as it was typed after a refused Pay, and says nothing of the refusal", async () => {
    await open(checkout())
    await fill(TYPED)
    await press()
    expect(form().textContent).toContain(REFUSAL)

    await leaveAndComeBack()

    expect(held(names)).toEqual(TYPED)
    expect(form().textContent).not.toContain(REFUSAL)
  })

  it("holds what was typed without a press, and what was typed after the refusal, a field left empty too", async () => {
    await open(checkout())
    await fill({ ...TYPED, city: "" })
    await leaveAndComeBack()
    expect(held(names)).toEqual({ ...TYPED, city: "" })

    await press()
    const after = { phone: "9830012345", province: "", address_1: "House 22" }
    await fill(after)
    await leaveAndComeBack()
    expect(held(names)).toEqual({ ...TYPED, city: "", ...after })
  })
})

describe("an address's form, left and shown again", () => {
  const MISSING = "Enter your house, flat or building."
  const box = () => form().querySelector<HTMLInputElement>("[name=make_default]")!

  beforeEach(async () => {
    vi.mocked(lookupAddressPin).mockImplementation(async (_previous, data) => ({
      ok: true,
      pincode: String(data.get("postal_code")),
      ...{ state_code: "in-wb", district: "Kolkata", serviceable: true },
      delivery: { tone: "success", text: "We deliver there.", note: "We deliver there." },
      cod: { offered: true, reason: null },
    }))
    vi.mocked(saveAddress).mockImplementation(async (_previous, data) => ({
      ok: false,
      code: "invalid_address",
      message: "Fix 1 thing to continue",
      errors: { address_1: MISSING },
      fields: { ...addressValuesOf(data), make_default: String(data.get("make_default") ?? "") },
    }))
    await open(
      <AddressForm
        labelledBy="address-heading"
        addressId={null}
        defaults={EMPTY_ADDRESS_VALUES}
        initialLookup={null}
        states={STATES}
        defaultNote={null}
        cancelHref="/account/addresses"
      />
    )
  })

  it("holds every field and the default box as they were left after a refused save, and says nothing of the refusal", async () => {
    await fill({ ...TYPED, address_1: "" })
    await act(async () => box().click())
    await press()
    expect(form().textContent).toContain("Fix 1 thing to continue")
    expect(form().textContent).toContain(MISSING)

    await leaveAndComeBack()

    expect(held(names)).toEqual({ ...TYPED, address_1: "" })
    expect(box().checked).toBe(true)
    expect(form().textContent).not.toContain("Fix 1 thing to continue")
    expect(form().textContent).not.toContain(MISSING)
  })
})
