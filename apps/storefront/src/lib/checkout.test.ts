import { describe, expect, it } from "vitest"

import { paise } from "@artisankatha/shared"

import {
  checkoutChoice,
  chooseAddress,
  finishedSections,
  savedAddress,
  shownTotal,
  totalChanged,
} from "./checkout"

const kept = {
  first_name: "Asha",
  last_name: "Rao",
  phone: "+919876543210",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700019",
}

describe("savedAddress", () => {
  it("shows a cart's address to the customer whose cart it is, the phone as ten digits", () => {
    const cart = { customer_id: "cus_asha", shipping_address: kept }

    expect(savedAddress(cart, "cus_asha")).toEqual({ ...kept, phone: "9876543210", landmark: "" })
  })

  it("shows the landmark that the address keeps", () => {
    const landmark = { metadata: { landmark: "Opposite the lake" } }
    const cart = { customer_id: "cus_asha", shipping_address: { ...kept, ...landmark } }

    expect(savedAddress(cart, "cus_asha")?.landmark).toBe("Opposite the lake")
  })

  it("shows nothing of a cart that is another customer's", () => {
    const cart = { customer_id: "cus_asha", shipping_address: kept }

    expect(savedAddress(cart, "cus_bela")).toBeNull()
  })

  it("shows nothing of a cart that is nobody's yet", () => {
    expect(savedAddress({ customer_id: null, shipping_address: kept }, "cus_bela")).toBeNull()
  })

  it("takes a new cart's address, which names only the country, as no address", () => {
    const cart = { customer_id: "cus_asha", shipping_address: { address_1: null } }

    expect(savedAddress(cart, "cus_asha")).toBeNull()
  })
})

// The old checkoutAccount cases, for this store's shapes: the bag's address arrives as the
// form's fields, and the account's phone as its ten digits.
describe("checkoutChoice", () => {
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
  const station = {
    ...home,
    first_name: "Ananya",
    address_1: "House 22, Station Road",
    address_2: "Bhubandanga",
    landmark: "Near Bolpur station",
    city: "Bolpur",
    postal_code: "731204",
  }
  const customer = {
    email: "priya@example.com",
    firstName: "Priya",
    lastName: "Sen",
    name: "Priya Sen",
    phone: "9830012345",
  }
  const saved = [
    { id: "caddr_1", isDefault: true, fields: home },
    { id: "caddr_2", isDefault: false, fields: station },
  ]

  it("shows the account's name and email, each saved address as its card names it, and chooses the default", () => {
    const { account, defaults } = checkoutChoice(null, customer, saved)
    expect(account).toEqual({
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
          line: "House 22, Station Road, Bhubandanga, Near Bolpur station, Bolpur, West Bengal 731204",
          pincode: "731204",
        },
      ],
      chosen: "caddr_1",
    })
    expect(defaults).toMatchObject({ phone: "9830012345" })
  })

  it("chooses the saved address the bag already holds, and a new address for one it does not", () => {
    const holding = (fields: typeof home) => ({ ...fields, phone: "9876543210" })
    expect(checkoutChoice(holding(station), customer, saved).account.chosen).toBe("caddr_2")
    const typed = checkoutChoice(holding({ ...station, address_1: "House 23" }), customer, saved)
    expect(typed.account.chosen).toBeNull()
    expect(typed.defaults).toMatchObject({
      first_name: "Ananya",
      address_1: "House 23",
      phone: "9876543210",
    })
  })

  it("starts a new address with the account's name, which the shopper sees above it, when nothing holds another", () => {
    const { defaults } = checkoutChoice(null, customer, [])
    expect(defaults).toMatchObject({ first_name: "Priya", last_name: "Sen", address_1: "" })
  })

  it("leaves a new address's fields empty while the bag holds a saved one", () => {
    const { defaults } = checkoutChoice({ ...station, phone: "9876543210" }, customer, saved)
    expect(defaults).toMatchObject({ address_1: "", postal_code: "", phone: "9876543210" })
  })

  it("takes the chosen saved address's mobile number for an account that has none", () => {
    const { defaults } = checkoutChoice(null, { ...customer, phone: "" }, [
      { id: "caddr_1", isDefault: true, fields: { ...home, phone: "9434055678" } },
    ])
    expect(defaults.phone).toBe("9434055678")
  })

  it("chooses a new address for an account with none saved, its phone empty when the account has none", () => {
    const { account, defaults } = checkoutChoice(null, { ...customer, phone: "" }, [])
    expect(account.chosen).toBeNull()
    expect(account.saved).toEqual([])
    expect(defaults.phone).toBe("")
  })
})

// What a press of Pay chose, the store's own cases (ADR 0096).
describe("chooseAddress", () => {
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
  const saved = [{ id: "caddr_1", isDefault: true, fields: home }]
  const form = (entries: Record<string, string>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(entries)) data.set(name, value)
    return data
  }

  it("reads a saved address by its id, with the number typed, and keeps nothing", () => {
    const posted = form({ address_id: "caddr_1", phone: "9876543210", save_address: "on" })
    expect(chooseAddress(posted, { customer: { phone: "" }, saved })).toEqual({
      fields: { ...home, phone: "9876543210" },
      isSaved: true,
      saveAddress: false,
      savePhone: false,
    })
  })

  it("answers gone for an id the account doesn't keep, such as another customer's", () => {
    const posted = form({ address_id: "caddr_other", phone: "9876543210" })
    expect(chooseAddress(posted, { customer: { phone: "" }, saved })).toBe("gone")
  })

  it("keeps a new address while the box is ticked, and the number for an account without one", () => {
    const posted = form({ ...home, address_1: "House 23", save_address: "on" })
    const choice = chooseAddress(posted, { customer: { phone: "" }, saved })
    expect(choice).toMatchObject({ isSaved: false, saveAddress: true, savePhone: true })
    const numbered = chooseAddress(posted, { customer: { phone: "9830012345" }, saved })
    expect(numbered).toMatchObject({ saveAddress: true, savePhone: false })
  })

  it("keeps nothing while the box is unticked, nor an address the account already keeps", () => {
    const unticked = form({ ...home, address_1: "House 23" })
    expect(chooseAddress(unticked, { customer: { phone: "" }, saved })).toMatchObject({
      saveAddress: false,
      savePhone: false,
    })
    // The same place, typed with spaces around a line, and another number.
    const again = form({
      ...home,
      address_1: " Flat 4B, Rosewood Apartments ",
      phone: "9876543210",
      save_address: "on",
    })
    expect(chooseAddress(again, { customer: { phone: "" }, saved })).toMatchObject({
      saveAddress: false,
      savePhone: true,
    })
  })
})

// The old finishedSections cases, for this store's shapes: the bag's address as the form's fields
// hold it, and the account's email, which the form shows as text (ADR 0095, ADR 0097).
describe("finishedSections", () => {
  const saved = {
    first_name: "Asha",
    last_name: "Sen",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    landmark: "",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    phone: "9876543210",
  }

  it("has nothing finished before the bag holds the shopper's details", () => {
    expect(finishedSections(null, "asha@example.com")).toEqual({ contact: null, address: null })
  })

  it("has nothing finished while the cart's address is the stub Medusa keeps before anything is saved", () => {
    const stub = {
      first_name: "",
      last_name: "",
      address_1: "",
      address_2: "",
      landmark: "",
      city: "",
      province: "",
      postal_code: "",
      phone: "",
    }
    expect(finishedSections(stub, "asha@example.com")).toEqual({ contact: null, address: null })
    expect(finishedSections({ ...stub, postal_code: "700029" }, "asha@example.com")).toEqual({
      contact: null,
      address: null,
    })
  })

  it("reads the saved contact and address back as the phone's collapsed cards say them", () => {
    expect(finishedSections(saved, "asha@example.com")).toEqual({
      contact: ["asha@example.com", "+91 98765 43210"],
      address: "Asha Sen, 12 Lake Road, Southern Avenue, Kolkata, West Bengal 700029",
    })
  })

  it("names the landmark where the parcel label does", () => {
    expect(
      finishedSections({ ...saved, landmark: "Near the lake" }, "asha@example.com").address
    ).toBe("Asha Sen, 12 Lake Road, Southern Avenue, Near the lake, Kolkata, West Bengal 700029")
  })
})

// The store's own cases: Place order sends the total the page showed (ADR 0100).
describe("shownTotal", () => {
  const posted = (total?: string) => {
    const form = new FormData()
    if (total !== undefined) form.set("total", total)
    return form
  }

  it("reads the total the page showed, in whole paise", () => {
    expect(shownTotal(posted("84900"))).toBe(84_900)
    expect(shownTotal(posted("0"))).toBe(0)
  })

  it("reads nothing from a form that sent no total, or one that isn't whole paise", () => {
    for (const form of [posted(), posted(""), posted("849.00"), posted("-1"), posted("1e5")]) {
      expect(shownTotal(form)).toBeNull()
    }
  })
})

describe("totalChanged", () => {
  it("says the total the bag comes to now, and what to do", () => {
    expect(totalChanged(paise(94_900))).toEqual({
      code: "total_changed",
      message: "Your total is now ₹949. Check it, then press Place order again.",
    })
  })
})
