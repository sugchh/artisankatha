import { describe, expect, it } from "vitest"

import { customerMessage, paise, type PincodeDTO } from "@artisankatha/shared"

import {
  checkoutChoice,
  chooseAddress,
  codBeforePin,
  codChoice,
  deliverySentence,
  finishedSections,
  lookupAnswer,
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

  // The store's own: Pay sends the total the page showed too (ADR 0137).
  it("names Pay for a press of Pay", () => {
    expect(totalChanged(paise(94_900), "razorpay").message).toBe(
      "Your total is now ₹949. Check it, then press Pay again."
    )
  })
})

// The old store's checkout.test.ts cases for the PIN code's answer at the checkout, whole: the
// Delivery panel's sentence, the answer the island shows, and cash on delivery before and after a
// PIN code. Its reasons are the shared words of each refusal code, which customerMessage writes.

const served: PincodeDTO = {
  state_code: "in-wb",
  state_name: "West Bengal",
  district_suggestion: "Kolkata",
  serviceable: true,
  cod_available: true,
  cod_reason: null,
  promise: { dispatch_by: "2026-10-05", window_start: "2026-10-07", window_end: "2026-10-11" },
}

describe("deliverySentence", () => {
  it("writes the dated window and the dispatch date for a served PIN", () => {
    expect(deliverySentence("700029", served)).toEqual({
      tone: "success",
      text: "We deliver to 700029. Your order leaves by Monday 5\u00a0October and reaches you 7 to 11\u00a0October.",
      note: "We deliver to 700029.",
    })
  })

  it("says the date follows while the courier gave none, and that an unserved PIN is not delivered to", () => {
    expect(deliverySentence("700029", { ...served, promise: null })).toEqual({
      tone: "info",
      text: "We deliver to 700029. We'll email you the delivery date once your order is packed.",
      note: "We deliver to 700029.",
    })
    expect(
      deliverySentence("794001", { ...served, serviceable: false, cod_available: false })
    ).toEqual({
      tone: "danger",
      text: "We can't deliver to 794001 yet. Try another PIN code.",
      note: "We can't deliver to 794001 yet. Try another PIN code.",
    })
  })
})

describe("lookupAnswer", () => {
  it("writes the island's answer from the PIN route's: the fields' state and district, the dates and the cash-on-delivery choice", () => {
    expect(lookupAnswer("700029", served)).toEqual({
      ok: true,
      pincode: "700029",
      state_code: served.state_code,
      district: served.district_suggestion,
      serviceable: true,
      delivery: deliverySentence("700029", served),
      cod: { offered: true, reason: null },
    })
  })

  it("reads a courier outage asked for cash on delivery as the same outage asked for paying online, not as an unserved PIN", () => {
    // The PIN route fails cash on delivery closed while the courier cannot
    // be reached (04 D.5, ADR-189), and fails paying online open.
    const outage = {
      cod_available: false,
      cod_reason: "serviceability_unavailable",
      promise: null,
    } as const
    const prepaid = lookupAnswer("700029", { ...served, ...outage, serviceable: true })
    const cod = lookupAnswer("700029", { ...served, ...outage, serviceable: false })

    expect(cod.delivery).toEqual({
      tone: "info",
      text: "We deliver to 700029. We'll email you the delivery date once your order is packed.",
      note: "We deliver to 700029.",
    })
    expect(cod.cod).toEqual({
      offered: false,
      reason: customerMessage("serviceability_unavailable"),
    })
    // Every field the island gets, the PIN's served state included, is the prepaid outage's.
    expect(cod.serviceable).toBe(true)
    expect(cod).toEqual(prepaid)
    // The fields' state and city are the directory's, cleared when it can't place the PIN (ADR-339).
    expect(cod).toMatchObject({ state_code: "in-wb", district: "Kolkata" })
    expect(
      lookupAnswer("700029", {
        ...served,
        ...outage,
        serviceable: false,
        state_code: null,
        state_name: null,
        district_suggestion: null,
      })
    ).toMatchObject({ state_code: null, district: null })
  })
})

describe("codChoice", () => {
  it("offers cash on delivery when the bag may have it, and names the rule otherwise", () => {
    expect(codChoice(served)).toEqual({ offered: true, reason: null })
    expect(codChoice({ ...served, cod_available: false, cod_reason: "order_over_limit" })).toEqual({
      offered: false,
      reason: "Cash on delivery is for orders up to ₹5,000, so please pay online for this one.",
    })
    expect(codChoice({ ...served, cod_available: false, cod_reason: null })).toEqual({
      offered: false,
      reason: "Cash on delivery isn't available at this PIN code. Please pay online.",
    })
    // An unserved PIN is the reason itself, not a word about paying online.
    expect(
      codChoice({ ...served, serviceable: false, cod_available: false, cod_reason: null })
    ).toEqual({ offered: false, reason: "Cash on delivery needs a PIN code we deliver to." })
  })
})

// The store's own (ADR 0204): the reason in words that send nobody to pay online, for the shopper who can't.
describe("the reason that cash isn't offered, alone", () => {
  it("comes with a PIN code's answer beside the reason that names paying online", () => {
    const full = { ...served, cod_available: false, cod_reason: "cash_orders_open" } as const
    expect(lookupAnswer("700029", full).codAlone).toBe(
      "Up to 3 cash on delivery orders can be on their way to one account or mobile number."
    )
    expect(lookupAnswer("700029", { ...full, cod_reason: null }).codAlone).toBe(
      "Cash on delivery isn't available at this PIN code."
    )
    expect(lookupAnswer("700029", { ...full, serviceable: false, cod_reason: null }).codAlone).toBe(
      "Cash on delivery needs a PIN code we deliver to."
    )
    expect(lookupAnswer("700029", served).codAlone).toBeUndefined()
  })

  it("stands before any PIN for a bag that cash can't pay for", () => {
    expect(codBeforePin({ eligible: false, reason: "order_over_limit" }, false)).toBe(
      "Cash on delivery is for orders up to ₹5,000."
    )
    expect(codBeforePin({ eligible: true }, false)).toBe(
      "Enter your PIN code to see if cash on delivery is available."
    )
  })
})

describe("codBeforePin", () => {
  it("asks for the PIN while the bag itself may have cash on delivery", () => {
    expect(codBeforePin({ eligible: true })).toBe(
      "Enter your PIN code to see if cash on delivery is available."
    )
  })

  it("names the bag's own refusal before any PIN, since no PIN changes it", () => {
    expect(codBeforePin({ eligible: false, reason: "piece_not_eligible" })).toBe(
      "One piece in your bag can't be paid for on delivery, so this order needs paying online."
    )
    expect(codBeforePin({ eligible: false, reason: "order_over_limit" })).toBe(
      "Cash on delivery is for orders up to ₹5,000, so please pay online for this one."
    )
  })
})

// The store's own: the backend judges cash on delivery once (its single cash verdict), so a courier
// that can't be asked about a bag the cash rules refuse answers with that rule's reason, not
// serviceability_unavailable. Nobody serves a PIN code only when the route says so with no reason.
describe("lookupAnswer while the courier can't be asked about a bag cash refuses", () => {
  it.each(["cod_disabled", "piece_not_eligible", "order_over_limit"] as const)(
    "reads the PIN as served, its date to follow, with the rule as cash's reason (%s)",
    (reason) => {
      const answer = lookupAnswer("700029", {
        ...served,
        serviceable: false,
        cod_available: false,
        cod_reason: reason,
        promise: null,
      })
      expect(answer.serviceable).toBe(true)
      expect(answer.delivery).toEqual({
        tone: "info",
        text: "We deliver to 700029. We'll email you the delivery date once your order is packed.",
        note: "We deliver to 700029.",
      })
      expect(answer.delivery.text).not.toContain("can't deliver")
      expect(answer.cod).toEqual({ offered: false, reason: customerMessage(reason) })
    }
  )
})
