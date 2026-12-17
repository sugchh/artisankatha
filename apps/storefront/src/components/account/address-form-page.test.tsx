// @vitest-environment happy-dom
import type { PincodeDTO } from "@artisankatha/shared"
import { act, type ComponentProps, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { lookupAddressPin, saveAddress } from "@/lib/actions/addresses"
import { lookupAnswer } from "@/lib/checkout"
import { readAccount, type Account } from "@/lib/data/account"
import { readPincode } from "@/lib/data/pincode"
import { reportFailure } from "@/lib/report"

import { AddressFormSection } from "./address-form-page"

// Add an address and Edit in a browser's DOM: the request-time section
// rendered as the server renders it, with the account's reader and the PIN
// route stubbed, then the form running in the browser, its PIN lookup
// stubbed as its server action. Edit reads its saved PIN's answer on the
// server as the page renders, as checkout does (ADR-339), so a saved city
// and state that the answer would fill count as the PIN's own and follow a
// new PIN, and one the shopper corrected stays. The shopper types PINs and
// the test reads what the fields hold.
//
// The old file, with the new repo's way to ask the PIN code route about no bag: about no piece and
// no bag (ADR 0136). The page's frame posts Sign out, which is stubbed as the Addresses test does.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    InfoIcon: icon,
    MapPinIcon: icon,
    ShoppingBagIcon: icon,
    UserRoundIcon: icon,
  }
})
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND")
  }),
  unstable_isUnrecognizedActionError: () => false,
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/account", () => ({
  readAccount: vi.fn(),
  readForAccount: vi.fn(async (_here: string, read: (session: unknown) => unknown) =>
    read({ token: "jwt", customerId: "cus_1" })
  ),
}))
vi.mock("@/lib/data/pincode", () => ({ readPincode: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/actions/addresses", () => ({ saveAddress: vi.fn(), lookupAddressPin: vi.fn() }))
vi.mock("@/lib/actions/account", () => ({ signOut: "/sign-out" }))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** The PIN route's answers, the same on the server and for the form's lookup. */
const place = (state_code: string, district: string): PincodeDTO => ({
  state_code,
  state_name: null,
  district_suggestion: district,
  serviceable: true,
  cod_available: true,
  cod_reason: null,
  promise: null,
})
const DIRECTORY: Readonly<Record<string, PincodeDTO>> = {
  "700029": place("in-wb", "Kolkata"),
  "781001": place("in-as", "Guwahati"),
}

const home = {
  first_name: "Priya",
  last_name: "Sen",
  phone: "9830012345",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road, Ballygunge",
  landmark: "",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
}
const account = (city: string): Account => ({
  email: "priya@example.com",
  first_name: "Priya",
  last_name: "Sen",
  name: "Priya Sen",
  phone: null,
  addresses: [{ id: "caddr_1", isDefault: true, fields: { ...home, city } }],
})

let root: Root | undefined

beforeEach(() => {
  vi.mocked(readPincode).mockReset()
  vi.mocked(readPincode).mockImplementation(async (pincode) => DIRECTORY[pincode]!)
  vi.mocked(lookupAddressPin).mockReset()
  vi.mocked(lookupAddressPin).mockImplementation(async (_previous, data) => {
    const pincode = String(data.get("postal_code"))
    return lookupAnswer(pincode, DIRECTORY[pincode]!)
  })
  vi.mocked(reportFailure).mockClear()
  vi.mocked(readAccount).mockResolvedValue(account("Kolkata"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
})

/** Opens the page: the section as the server renders it, then the form in the browser. */
async function open(id?: string) {
  const section = await AddressFormSection(id ? { params: Promise.resolve({ id }) } : {})
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root!.render(section))
}

const field = <T extends HTMLInputElement | HTMLSelectElement = HTMLInputElement>(name: string) =>
  document.querySelector("form")!.elements.namedItem(name) as T
/** The state chosen, by the name the shopper reads. */
const stateChosen = () => field<HTMLSelectElement>("province").selectedOptions[0]?.textContent

/** Sets a field's value as the browser does when the shopper types, so React hears it. */
function setValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

/** Clears the field and types the text a character at a time, letting each answer land. */
async function type(input: HTMLInputElement, text: string) {
  await act(async () => setValue(input, ""))
  for (let end = 1; end <= text.length; end++) {
    await act(async () => setValue(input, text.slice(0, end)))
  }
}

describe("Edit: the saved PIN's answer as the page opens", () => {
  it("reads the saved PIN's answer on the server, asking nothing from the browser", async () => {
    await open("caddr_1")

    // The PIN alone, with no bag.
    expect(readPincode).toHaveBeenCalledExactlyOnceWith("700029", {
      kind: "piece",
      variantId: null,
    })
    expect(lookupAddressPin).not.toHaveBeenCalled()
    expect(field("city").value).toBe("Kolkata")
    expect(stateChosen()).toBe("West Bengal")
    expect(document.body.textContent).toContain("We deliver to 700029.")
  })

  it("replaces a saved city and state that match the saved PIN's answer with a new PIN's", async () => {
    await open("caddr_1")

    await type(field("postal_code"), "781001")

    expect(lookupAddressPin).toHaveBeenCalledOnce()
    expect(field("city").value).toBe("Guwahati")
    expect(stateChosen()).toBe("Assam")
  })

  it("keeps a city the shopper corrected, and follows the state", async () => {
    vi.mocked(readAccount).mockResolvedValue(account("Ballygunge"))
    await open("caddr_1")

    await type(field("postal_code"), "781001")

    expect(field("city").value).toBe("Ballygunge")
    expect(stateChosen()).toBe("Assam")
  })

  it("opens with the saved values when the server's read fails, and reports it by its label", async () => {
    const failure = new Error("down")
    vi.mocked(readPincode).mockRejectedValue(failure)
    await open("caddr_1")

    expect(reportFailure).toHaveBeenCalledWith("address_pin_prefill_failed", failure)
    expect(lookupAddressPin).not.toHaveBeenCalled()
    expect(field("city").value).toBe("Kolkata")
    expect(stateChosen()).toBe("West Bengal")
  })
})

describe("Add an address: a PIN whose lookup gets no answer", () => {
  it("clears the city and state an earlier PIN filled in", async () => {
    await open()
    expect(readPincode).not.toHaveBeenCalled()
    await type(field("postal_code"), "781001")
    expect(field("city").value).toBe("Guwahati")
    expect(stateChosen()).toBe("Assam")

    // No connection: the browser's request rejects, and the guard answers for it.
    vi.mocked(lookupAddressPin).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await type(field("postal_code"), "700029")

    expect(field("postal_code").value).toBe("700029")
    expect(field("city").value).toBe("")
    expect(stateChosen()).toBe("Choose state")
  })
})

describe("Add an address: a refused save, the store's own case", () => {
  it("keeps the default box as the shopper ticked it, with every field", async () => {
    vi.mocked(readAccount).mockResolvedValue({
      ...account("Kolkata"),
      addresses: [{ id: "caddr_1", isDefault: true, fields: home }],
    })
    vi.mocked(saveAddress).mockImplementation(async (_previous, data) => ({
      ok: false,
      code: "invalid_address",
      message: "Fix 1 thing to continue",
      errors: { phone: "Enter a 10-digit mobile number." },
      fields: {
        ...home,
        phone: String(data.get("phone")),
        address_1: String(data.get("address_1")),
        make_default: String(data.get("make_default") ?? ""),
      },
    }))
    await open()
    const box = field("make_default")
    await act(async () => box.click())
    await type(field("address_1"), "House 22, Station Road")
    await type(field("phone"), "12345")
    const save = document.querySelector<HTMLButtonElement>('button[type="submit"]')!
    await act(async () => save.click())

    expect(document.body.textContent).toContain("Fix 1 thing to continue")
    expect(field("make_default").checked).toBe(true)
    expect(field("address_1").value).toBe("House 22, Station Road")
    expect(field("phone").value).toBe("12345")
  })
})
