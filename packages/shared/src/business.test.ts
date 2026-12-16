import { describe, expect, it } from "vitest"

import {
  BUSINESS,
  announcementFor,
  codUpTo,
  freeDeliveryFrom,
  freePickupWithin,
  registeredAddressLines,
  // @ts-expect-error slice 66: the order pages say the last day to ask for a return
  returnLastDay,
  whatsAppHref,
} from "./business"
import { BusinessV1 } from "./business.schema"
import { lintClaims } from "./catalogue/claims"
import { formatINR, type Paise } from "./money"

// The old store's business.test.ts. The schema is a file of its own, which only this test runs, so
// the record can be read in a browser without it (ADR 0125). Its cases for a value marked for
// launch stay out: every value here is the owner's. So do the kind of body, which no page states,
// and the delivery fee's sum, which Medusa does (ADR 0007).

describe("BUSINESS", () => {
  it("is the parsed record, so an invalid value fails at import", () => {
    expect(BusinessV1.safeParse(BUSINESS).success).toBe(true)
  })

  it("carries the settled numbers and phrases", () => {
    expect(BUSINESS.trade_name).toBe("ArtisanKatha")
    expect(BUSINESS.registered_address.state_code).toBe("IN-WB")
    expect(BUSINESS.registered_address.state).toBe("West Bengal")
    expect(BUSINESS.registered_address.country).toBe("IN")
    expect(BUSINESS.support.hours).toBe("8 am to 8 pm IST, every day")
    expect(BUSINESS.shipping).toEqual({ flat_fee_paise: 9900, free_threshold_paise: 150000 })
    expect(BUSINESS.cod).toEqual({ enabled: true, max_order_paise: 500000 })
    expect(BUSINESS.returns).toEqual({
      window_days: 7,
      changed_mind_pickup_fee_paise: 0,
      refund_original_shipping_on_legal_floor: true,
    })
    expect(BUSINESS.cancellation_rule).toBe("until your order is packed")
    // 0 means no same-day dispatch: every order goes out the next working day.
    expect(BUSINESS.dispatch).toEqual({ cutoff_hour_ist: 0, festive_buffer_days: 2 })
    expect(BUSINESS.merchandising).toEqual({ new_badge_days: 21, small_batch_show_count_max: 5 })
  })

  it("carries the owner's identity values", () => {
    expect(BUSINESS.legal_name).toBe("SPECTRA")
    expect(BUSINESS.gstin).toBe("19ACZFS8610F1ZG")
    expect(BUSINESS.registered_address).toEqual({
      line1: "88A/1 Bosepukor Road",
      city: "Kolkata",
      state: "West Bengal",
      state_code: "IN-WB",
      postal_code: "700042",
      country: "IN",
    })
    expect(BUSINESS.grievance_officer).toEqual({
      name: "Somsuvra Chatterjee",
      designation: "Partner, SPECTRA",
      email: "spectra2016.spectra@gmail.com",
      phone: "+918335045430",
    })
    expect(BUSINESS.legal_maker_line).toBe(
      "Packed and marketed by SPECTRA, 88A/1 Bosepukor Road, Kolkata 700042, West Bengal"
    )
    expect(BUSINESS.support).toEqual({
      email: "sugamtele111@gmail.com",
      phone: "+917477793196",
      whatsapp: "+917477793196",
      hours: "8 am to 8 pm IST, every day",
    })
  })

  it.skip("slice 78: carries the address a shopper writes to about their data", () => {
    // @ts-expect-error slice 78: the privacy page brings it
    expect(BUSINESS.privacy_contact_email).toBe("sugamtele111@gmail.com")
  })

  it.skip("slice 65: carries the nickname of the courier's pickup location", () => {
    // @ts-expect-error slice 65: the shipments bring it
    expect(BUSINESS.shiprocket_pickup_location).toBe("Para, Purulia")
  })

  it("writes the announcement from the record's own numbers, so a changed number changes it", () => {
    expect(BUSINESS.announcement).toEqual([
      `Cash on delivery on bags up to ${formatINR(BUSINESS.cod.max_order_paise)}`,
      `Free delivery from ${formatINR(BUSINESS.shipping.free_threshold_paise)}`,
    ])
  })
})

describe("announcementFor", () => {
  it("leaves cash on delivery out while the record does not offer it", () => {
    expect(announcementFor({ ...BUSINESS.cod, enabled: false }, BUSINESS.shipping)).toEqual([
      `Free delivery from ${formatINR(BUSINESS.shipping.free_threshold_paise)}`,
    ])
  })
})

describe("freePickupWithin", () => {
  it("promises the free pickup within the window while the record charges nothing for it, and nothing otherwise", () => {
    expect(freePickupWithin({ ...BUSINESS.returns, window_days: 10 })).toBe(
      "Free pickup if you return within 10 days"
    )
    expect(
      freePickupWithin({ ...BUSINESS.returns, changed_mind_pickup_fee_paise: 4900 as Paise })
    ).toBeNull()
  })
})

describe("returnLastDay", () => {
  it.skip("slice 66: is the seventh day after delivery, a change-of-mind return still asked for on it", () => {
    expect(returnLastDay("2026-10-11")).toBe("2026-10-18")
    expect(returnLastDay("2026-10-15")).toBe("2026-10-22")
  })

  it.skip("slice 66: counts calendar days across a month's and a year's end, from the window the record holds", () => {
    expect(returnLastDay("2026-10-28")).toBe("2026-11-04")
    expect(returnLastDay("2026-12-29", { ...BUSINESS.returns, window_days: 10 })).toBe("2027-01-08")
  })
})

describe("codUpTo", () => {
  it("names the ceiling the record holds, the announcement's and the bag's one phrase", () => {
    const offer = { enabled: true, max_order_paise: 300000 as Paise }
    expect(codUpTo(offer)).toBe("Cash on delivery on bags up to ₹3,000")
    expect(announcementFor(offer, BUSINESS.shipping)[0]).toBe(codUpTo(offer))
  })
})

describe("freeDeliveryFrom", () => {
  it("names the threshold the record holds, the announcement's and the listing's one phrase", () => {
    const delivery = { flat_fee_paise: 9900 as Paise, free_threshold_paise: 200000 as Paise }
    expect(freeDeliveryFrom(delivery)).toBe("Free delivery from ₹2,000")
    expect(announcementFor({ ...BUSINESS.cod, enabled: false }, delivery)).toEqual([
      "Free delivery from ₹2,000",
    ])
  })
})

describe("the announcement and the blurb", () => {
  const withAnnouncement = (announcement: unknown) =>
    BusinessV1.safeParse({ ...BUSINESS, announcement })

  it("holds up to two sentences, and none hides the bar", () => {
    expect(withAnnouncement([]).success).toBe(true)
    expect(withAnnouncement(["Free delivery from ₹1,500"]).success).toBe(true)
    expect(withAnnouncement(["One", "Two", "Three"]).success).toBe(false)
    expect(withAnnouncement([" "]).success).toBe(false)
    expect(withAnnouncement("Free delivery from ₹1,500").success).toBe(false)
  })

  it("refuses a store-wide claim about how pieces are made, in either", () => {
    expect(withAnnouncement(["Free delivery", "Every piece made by hand in Bengal"]).success).toBe(
      false
    )
    expect(withAnnouncement(["Handmade in Bengal"]).success).toBe(false)
    expect(
      BusinessV1.safeParse({ ...BUSINESS, blurb: "Every piece is handcrafted." }).success
    ).toBe(false)
  })

  it("keeps the footer's blurb free of claim words, in the stall's own voice", () => {
    // The owner's words, which name the project's parent (23 November 2026).
    expect(BUSINESS.blurb).toBe(
      "ArtisanKatha is a project of Nanritam. It helps artisans from different regions of India earn a decent livelihood by selling their crafts."
    )
    expect(lintClaims(BUSINESS.blurb, null)).toEqual([])
  })

  it("derives the legal maker line from the legal name and the registered address", () => {
    expect(BUSINESS.legal_maker_line).toBe(
      `Packed and marketed by ${BUSINESS.legal_name}, ${BUSINESS.registered_address.line1}, ${BUSINESS.registered_address.city} ${BUSINESS.registered_address.postal_code}, ${BUSINESS.registered_address.state}`
    )
  })
})

describe("BusinessV1", () => {
  it("validates a value by its shape", () => {
    expect(BusinessV1.safeParse({ ...BUSINESS, gstin: "not a gstin" }).success).toBe(false)
    expect(
      BusinessV1.safeParse({
        ...BUSINESS,
        support: { ...BUSINESS.support, email: "not an address" },
      }).success
    ).toBe(false)
    expect(
      BusinessV1.safeParse({ ...BUSINESS, support: { ...BUSINESS.support, phone: "83350 45430" } })
        .success
    ).toBe(false)
    expect(
      BusinessV1.safeParse({
        ...BUSINESS,
        registered_address: { ...BUSINESS.registered_address, state_code: "IN-XX" },
      }).success
    ).toBe(false)
    expect(
      BusinessV1.safeParse({
        ...BUSINESS,
        registered_address: { ...BUSINESS.registered_address, postal_code: "0700" },
      }).success
    ).toBe(false)
  })

  it("keeps money in whole paise and the cut-off inside a day", () => {
    expect(
      BusinessV1.safeParse({
        ...BUSINESS,
        shipping: { flat_fee_paise: 99.5, free_threshold_paise: 0 },
      }).success
    ).toBe(false)
    expect(
      BusinessV1.safeParse({
        ...BUSINESS,
        dispatch: { cutoff_hour_ist: 24, festive_buffer_days: 2 },
      }).success
    ).toBe(false)
  })
})

describe("whatsAppHref", () => {
  it("links to wa.me with the number's digits alone", () => {
    expect(whatsAppHref("+91 98765 43210")).toBe("https://wa.me/919876543210")
  })
})

describe("registeredAddressLines", () => {
  const address = {
    line1: "88A/1 Bosepukor Road",
    city: "Kolkata",
    state: "West Bengal",
    state_code: "IN-WB",
    postal_code: "700042",
    country: "IN",
  } as const

  it("writes the address as its lines, the city with the state's name and the PIN last", () => {
    expect(registeredAddressLines(address)).toEqual([
      "88A/1 Bosepukor Road",
      "Kolkata, West Bengal 700042",
    ])
    expect(registeredAddressLines({ ...address, line2: "Near the lake" })).toEqual([
      "88A/1 Bosepukor Road",
      "Near the lake",
      "Kolkata, West Bengal 700042",
    ])
    // The state's name is the table's for its code, as the invoice prints it: the schema holds the
    // record to it, so the lines need no lookup.
    const misspelt = { ...BUSINESS, registered_address: { ...address, state: "W. Bengal" } }
    expect(BusinessV1.safeParse(misspelt).success).toBe(false)
  })
})
