import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useGuardedActionState } from "@/lib/action-state"
import { readAccount, type Account } from "@/lib/data/account"

import { SavedAddresses } from "./saved-addresses"
import { AddressFormSection } from "./address-form-page"

// The Addresses page and its add and edit page (04 TMA.4, E.4.9; ADR-226),
// rendered as the server renders their request-time sections with the
// account's reader stubbed: the cards with the default first and marked,
// Edit, Make default on every other card and a Delete whose label names the
// address, the empty state, and the form with the address's own values, the
// default box only where it changes something, and an id that is not the
// account's not found. The PIN route, which Edit asks for its saved PIN, is
// stubbed too (address-form-page.test.tsx holds what its answer does).

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    InfoIcon: icon,
    MapPinIcon: icon,
    PlusIcon: icon,
    ShoppingBagIcon: icon,
    Trash2Icon: icon,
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
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/account", () => ({
  readAccount: vi.fn(),
  readForAccount: vi.fn(async (_here: string, read: (session: unknown) => unknown) =>
    read({ token: "jwt", customerId: "cus_1" })
  ),
}))
vi.mock("@/lib/data/pincode", () => ({
  readPincode: vi.fn(async () => ({
    state_code: "in-wb",
    state_name: "West Bengal",
    district_suggestion: "Kolkata",
    serviceable: true,
    cod_available: true,
    cod_reason: null,
    promise: null,
  })),
}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/actions/addresses", () => ({
  saveAddress: vi.fn(),
  lookupAddressPin: vi.fn(),
  makeDefaultAddress: "/make-default",
  deleteAddress: "/delete",
}))
vi.mock("@/lib/actions/account", () => ({ signOut: "/sign-out" }))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
}))

const home = {
  first_name: "Priya",
  last_name: "Sen",
  phone: "9830012345",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road, Ballygunge",
  landmark: "Near Lake Kalibari",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
}
const station = {
  ...home,
  first_name: "Ananya",
  address_1: "House 22, Station Road",
  address_2: "Bhubandanga",
  landmark: "",
  city: "Bolpur",
  postal_code: "731204",
}
const account = (addresses: Account["addresses"]): Account => ({
  email: "priya@example.com",
  first_name: "Priya",
  last_name: "Sen",
  name: "Priya Sen",
  phone: null,
  addresses,
})
const both = account([
  { id: "caddr_1", isDefault: true, fields: home },
  { id: "caddr_2", isDefault: false, fields: station },
])

beforeEach(() => {
  vi.mocked(useGuardedActionState).mockReturnValue([null, "/act" as never, false])
})

describe("SavedAddresses", () => {
  it("shows each address as a card, the default first and marked, with Edit, Make default and a Delete that names it", async () => {
    vi.mocked(readAccount).mockResolvedValue(both)
    const markup = renderToStaticMarkup(await SavedAddresses())
    const cards = markup.split("<li ").slice(1)
    expect(cards).toHaveLength(2)
    expect(cards[0]).toContain("Default")
    expect(cards[0]).toContain("Priya Sen")
    expect(cards[0]).toContain("Near Lake Kalibari")
    expect(cards[0]).toContain("Kolkata, West Bengal 700029")
    expect(cards[0]).toContain("+91 98300 12345")
    expect(cards[0]).toContain('href="/account/addresses/caddr_1"')
    expect(cards[0]).not.toContain("Make default")
    expect(cards[0]).toContain(
      'aria-label="Delete the address at Flat 4B, Rosewood Apartments, Kolkata"'
    )
    expect(cards[1]).not.toContain("Default<")
    expect(cards[1]).toMatch(
      /<form action="\/make-default"[^>]*><input type="hidden" name="address_id" value="caddr_2"\/>/
    )
    // Delete asks first: the bin is a disclosure whose question holds the form.
    expect(cards[1]).toMatch(
      /<details[^>]*><summary aria-label="Delete the address at House 22, Station Road, Bolpur"[^>]*>[\s\S]*Delete this address\?<\/p><form[^>]*action="\/delete"[^>]*><input type="hidden" name="address_id" value="caddr_2"\/>/
    )
    expect(markup).toContain(
      "If you change or delete an address, your past orders keep the address they went to."
    )
  })

  it("says an account has no addresses yet, leaving Add an address to the heading row", async () => {
    vi.mocked(readAccount).mockResolvedValue(account([]))
    const markup = renderToStaticMarkup(await SavedAddresses())
    expect(markup).toContain("No addresses yet")
    expect(markup).not.toContain("<a ")
  })
})

describe("AddressFormSection", () => {
  const section = async (id?: string) =>
    renderToStaticMarkup(await AddressFormSection(id ? { params: Promise.resolve({ id }) } : {}))

  it("adds an address with every field, its mobile number, and the default box", async () => {
    vi.mocked(readAccount).mockResolvedValue(both)
    const markup = await section()
    for (const name of ["first_name", "phone", "postal_code", "city", "address_1", "landmark"]) {
      expect(markup).toContain(`name="${name}"`)
    }
    expect(markup).toContain('<select id="')
    expect(markup).toMatch(/<input type="checkbox"[^>]*name="make_default"/)
    expect(markup).toContain("Make this my default address")
    expect(markup).not.toContain('name="address_id"')
    // The button's label shares its cell with "Saving", hidden until it is pressed (ADR 0136).
    expect(markup).toMatch(/<button type="submit"[^>]*><span[^>]*><span[^>]*>Save address<\/span>/)
  })

  it("says the account's first address becomes its default in the box's place", async () => {
    vi.mocked(readAccount).mockResolvedValue(account([]))
    const markup = await section()
    expect(markup).not.toContain('name="make_default"')
    expect(markup).toContain("Your first address becomes your default")
  })

  it("edits the account's own address with its values, and the default says so", async () => {
    vi.mocked(readAccount).mockResolvedValue(both)
    const markup = await section("caddr_1")
    expect(markup).toContain('<input type="hidden" name="address_id" value="caddr_1"/>')
    expect(markup).toContain('value="Flat 4B, Rosewood Apartments"')
    expect(markup).toContain('value="9830012345"')
    expect(markup).toMatch(/<option value="in-wb" selected="">West Bengal<\/option>/)
    expect(markup).toContain("This is your default address")
    expect(await section("caddr_2")).toContain('name="make_default"')
  })

  it("finds no address that is not the account's", async () => {
    vi.mocked(readAccount).mockResolvedValue(both)
    await expect(section("caddr_9")).rejects.toThrow("NOT_FOUND")
  })
})
