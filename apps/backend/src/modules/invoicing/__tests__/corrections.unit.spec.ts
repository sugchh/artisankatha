import type { Paise } from "@artisankatha/shared"

import {
  correctionsMissing,
  invoicedOfReturned,
  refundsToCredit,
  taxCorrections,
  type TaxFacts,
} from "../corrections"

// The one rule for an order's GST corrections (04 D.4 `invoice-credit-note`;
// 03 §3.2.4, §5.5; ADR-238): an invoiced order cancelled before any of its
// goods left gets its invoice cancelled and no credit note in the invoice's
// IST month, and one credit note for what the invoice has left, reason
// `cancellation`, in a later one; a refund of an invoiced order gets one
// credit note, reason `rto` when a received return came back to origin,
// `return` for another received return, otherwise `refund`, unless the order
// is cancelled; a received return of an invoiced order nobody paid for (cash
// on delivery returned to origin) gets one for what came back, because no
// refund will follow; and nothing is answered twice. The seam is the pure
// function; the booted suite proves it on Medusa's own events.

const paise = (value: number) => value as Paise

const at = (date: string) => new Date(`${date}T06:00:00.000Z`)

const facts = (overrides: Partial<TaxFacts> = {}): TaxFacts => ({
  order_id: "order_1",
  canceled_at: null,
  shipped: true,
  invoice: { status: "issued", issued_at: at("2026-10-05") },
  captured: true,
  refunds: [],
  returns: [],
  answered: [],
  ...overrides,
})

const rtoReturn = {
  id: "return_rto",
  received_at: at("2026-10-05"),
  items: [{ item_id: "ordli_saree", quantity: 1, reason: "rto" }],
}

// The store's own cases (ADR 0171): an invoice says what its order came to when it was issued, so money
// that had gone back by then is not in it, and a note for that would take its tax back twice.
describe("refundsToCredit", () => {
  const refund = (id: string, rupees: number, created_at: string) => ({
    ...{ id, amount_paise: paise(rupees * 100), created_at: at(created_at) },
  })
  const [first, second, third] = [
    refund("ref_1", 200, "2026-10-01"),
    refund("ref_2", 200, "2026-10-06"),
    refund("ref_3", 100, "2026-10-07"),
  ]
  /** What each refund asks a note for, of an order whose shopper paid this and whose invoice says that. */
  const asked = (
    refunds: Parameters<typeof refundsToCredit>[0],
    captured: number,
    invoiced: number
  ) =>
    refundsToCredit(refunds, { captured: paise(captured), invoiced: paise(invoiced) }).map(
      ({ id, amount_paise }) => `${id} ${amount_paise}`
    )

  it("is every refund, whole, of an invoice that charged all that was paid, or more", () => {
    expect(asked([first, second], 159_800, 159_800)).toEqual(["ref_1 20000", "ref_2 20000"])
    // Of a cash order of two pieces one came back before the cash was recorded: the rest was paid.
    expect(asked([first], 149_900, 299_800)).toEqual(["ref_1 20000"])
  })

  it("is no refund that the invoice left out, whether it went before the invoice or just after", () => {
    // ₹1,598 less ₹200, invoiced as ₹1,398. And two pieces edited to one, whose price went back.
    expect(asked([first], 159_800, 139_800)).toEqual([])
    expect(asked([refund("ref_1", 1499, "2026-10-06")], 299_800, 149_900)).toEqual([])
  })

  it("is the refunds since, and never the one before, though both are of one amount", () => {
    expect(asked([second, first], 159_800, 139_800)).toEqual(["ref_2 20000"])
    expect(asked([third, second, first], 159_800, 139_800)).toEqual(["ref_2 20000", "ref_3 10000"])
    expect(asked([first, second, third], 159_800, 119_800)).toEqual(["ref_3 10000"])
  })

  it("is the rest of a refund that gave back more than the invoice left out", () => {
    // The difference of an edit and ₹100 for a late parcel, sent in one.
    const both = refund("ref_1", 1599, "2026-10-06")
    expect(asked([both, third], 299_800, 149_900)).toEqual(["ref_1 10000", "ref_3 10000"])
  })

  describe("once more was paid after the invoice", () => {
    /** An invoice of one piece at ₹1,499 and its delivery, and a second piece that an edit added. */
    const paid = (amount: number, date: string) => ({ amount_paise: paise(amount), at: at(date) })
    const invoiced = {
      ...{ captured: paise(0), invoiced: paise(159_800) },
      later: [paid(309_700, "2026-10-05")],
    }
    const askedOf = (
      refunds: Parameters<typeof refundsToCredit>[0],
      back: (id: string) => number = () => 0,
      sums: Parameters<typeof refundsToCredit>[1] = invoiced
    ) =>
      refundsToCredit(refunds, { ...sums, back: ({ id }) => paise(back(id)) }).map(
        ({ id, amount_paise }) => `${id} ${amount_paise}`
      )
    const piece = refund("ref_1", 1499, "2026-10-06")

    it("is the refund of a piece that came back, which the invoice has", () => {
      expect(askedOf([piece], () => 149_900)).toEqual(["ref_1 149900"])
      // The second refund finds the piece's price credited: it is of the piece that no invoice has.
      const second = refund("ref_2", 1499, "2026-10-07")
      expect(askedOf([piece, second], () => 149_900)).toEqual(["ref_1 149900"])
      const third = refund("ref_3", 99, "2026-10-08")
      expect(askedOf([piece, second, third], () => 149_900)).toEqual(["ref_1 149900", "ref_3 9900"])
    })

    it("is none of the money that nothing was invoiced for, when no piece came back", () => {
      expect(askedOf([piece])).toEqual([])
      expect(askedOf([refund("ref_1", 1599, "2026-10-06")])).toEqual(["ref_1 10000"])
    })

    it("is every refund of the courier's cash, which is the invoice's own", () => {
      const cash = { ...invoiced, later: [paid(159_800, "2026-10-05")] }
      expect(askedOf([second, third], undefined, cash)).toEqual(["ref_2 20000", "ref_3 10000"])
    })

    it("is a refund from before that money came, whole, and the money's own refund after it none", () => {
      const goodwill = refund("ref_1", 200, "2026-10-06")
      const back = refund("ref_2", 1499, "2026-10-08")
      const added = {
        ...{ captured: paise(159_800), invoiced: paise(159_800) },
        later: [paid(149_900, "2026-10-07")],
      }
      expect(askedOf([goodwill, back], undefined, added)).toEqual(["ref_1 20000"])
    })

    it("leaves out what an edit down had left to give back, and then the money of an edit up", () => {
      const both = {
        ...{ captured: paise(299_800), invoiced: paise(149_900) },
        later: [paid(100_000, "2026-10-06")],
      }
      const added = refund("ref_2", 1000, "2026-10-07")
      expect(askedOf([piece, added, third], undefined, both)).toEqual(["ref_3 10000"])
    })
  })

  it("takes a paisa between the two for rounding", () => {
    expect(asked([first], 159_801, 159_800)).toEqual(["ref_1 20000"])
    expect(asked([first], 159_801, 139_800)).toEqual([])
    expect(asked([first], 159_799, 139_800)).toEqual([])
    expect(asked([first], 159_802, 159_800)).toEqual(["ref_1 19998"])
  })
})

describe("invoicedOfReturned", () => {
  const lines = [
    { item_id: "ordli_saree", quantity: 3, line_total_paise: paise(100_000) },
    { item_id: "ordli_stole", quantity: 1, line_total_paise: paise(49_900) },
  ] as unknown as Parameters<typeof invoicedOfReturned>[0]["lines"]
  const back = (id: string, item_id: string, quantity: number, received: string) => ({
    ...{ id, received_at: at(received), items: [{ item_id, quantity, reason: null }] },
  })

  it("is the share of each line that was back by then, and never more than the invoice has", () => {
    const returns = [
      back("return_1", "ordli_saree", 2, "2026-10-05"),
      back("return_2", "ordli_stole", 2, "2026-10-07"),
      back("return_3", "ordli_other", 1, "2026-10-05"),
    ]
    const by = (date: string) => invoicedOfReturned({ lines }, returns, at(date))
    expect([by("2026-10-04"), by("2026-10-05"), by("2026-10-07")]).toEqual([0, 66_667, 116_567])
  })
})

describe("taxCorrections", () => {
  // The store's own case (ADR 0171): the next press of Create shipment replaces the invoice.
  it("credits no refund while nothing has left and the invoice is to be replaced, and cancels it with its order", () => {
    const refunds = [{ id: "ref_1", amount_paise: paise(39_900), created_at: at("2026-10-06") }]
    const stopped = { shipped: false, refunds }
    expect(taxCorrections(facts({ ...stopped, to_replace: true }), { event: "refunded" })).toEqual(
      []
    )
    expect(taxCorrections(facts(stopped), { event: "refunded" })).toHaveLength(1)
    const cancelled = { ...stopped, to_replace: true, canceled_at: at("2026-10-08") }
    expect(taxCorrections(facts(cancelled), { event: "canceled" })).toEqual([
      { kind: "cancel_invoice" },
    ])
  })

  describe("an order cancelled", () => {
    it("cancels the issued invoice of an order whose goods never left, cancelled in the invoice's month, and issues no credit note", () => {
      expect(
        taxCorrections(facts({ canceled_at: at("2026-10-08"), shipped: false }), {
          event: "canceled",
        })
      ).toEqual([{ kind: "cancel_invoice" }])
    })

    it("leaves the invoice issued and credits what it has left, reason cancellation, for an order cancelled in a later month", () => {
      expect(
        taxCorrections(facts({ canceled_at: at("2026-11-02"), shipped: false }), {
          event: "canceled",
        })
      ).toEqual([
        {
          kind: "credit_note",
          ref: "order_1",
          reason: "cancellation",
          request: { kind: "cancellation" },
        },
      ])
    })

    it("reads the month on the IST calendar, whose months turn at 18:30 UTC", () => {
      const corrected = (invoicedAt: string, cancelledAt: string) =>
        taxCorrections(
          facts({
            invoice: { status: "issued", issued_at: new Date(invoicedAt) },
            canceled_at: new Date(cancelledAt),
            shipped: false,
          }),
          { event: "canceled" }
        ).map((correction) => correction.kind)

      // Invoiced on 31 October at 15:30 IST; cancelled at 23:59 that night, or at 00:00 on 1 November.
      expect(corrected("2026-10-31T10:00:00Z", "2026-10-31T18:29:59Z")).toEqual(["cancel_invoice"])
      expect(corrected("2026-10-31T10:00:00Z", "2026-10-31T18:30:00Z")).toEqual(["credit_note"])
      // Invoiced at 00:00 IST on 1 October, still 30 September in UTC, and cancelled later that month.
      expect(corrected("2026-09-30T18:30:00Z", "2026-10-20T06:00:00Z")).toEqual(["cancel_invoice"])
      // Invoiced on 31 December, cancelled on 1 January.
      expect(corrected("2026-12-31T06:00:00Z", "2026-12-31T19:00:00Z")).toEqual(["credit_note"])
    })

    it("issues no second credit note for a cancellation one already answers", () => {
      expect(
        taxCorrections(
          facts({ canceled_at: at("2026-11-02"), shipped: false, answered: ["order_1"] }),
          { event: "canceled" }
        )
      ).toEqual([])
    })

    it("does nothing for an order cancelled before it was invoiced, or whose invoice is already cancelled", () => {
      expect(
        taxCorrections(facts({ canceled_at: at("2026-10-08"), shipped: false, invoice: null }), {
          event: "canceled",
        })
      ).toEqual([])
      expect(
        taxCorrections(
          facts({
            canceled_at: at("2026-10-08"),
            shipped: false,
            invoice: { status: "cancelled", issued_at: at("2026-10-05") },
          }),
          { event: "canceled" }
        )
      ).toEqual([])
    })

    it("leaves the invoice of an order whose goods had left", () => {
      expect(
        taxCorrections(facts({ canceled_at: at("2026-10-08") }), { event: "canceled" })
      ).toEqual([])
    })
  })

  describe("a payment refunded", () => {
    it("issues one credit note per refund the order's notes do not answer yet, reason refund when nothing came back", () => {
      const corrections = taxCorrections(
        facts({
          refunds: [
            { id: "ref_1", amount_paise: paise(10_000), created_at: at("2026-10-01") },
            { id: "ref_2", amount_paise: paise(5_000), created_at: at("2026-10-02") },
          ],
          answered: ["ref_1"],
        }),
        { event: "refunded" }
      )

      expect(corrections).toEqual([
        {
          kind: "credit_note",
          ref: "ref_2",
          reason: "refund",
          request: { kind: "refund", amount_paise: 5_000, returned: {} },
        },
      ])
    })

    it("gives the reason rto when a received return came back to origin, with every piece back counted", () => {
      const corrections = taxCorrections(
        facts({
          refunds: [{ id: "ref_1", amount_paise: paise(159_800), created_at: at("2026-10-06") }],
          returns: [rtoReturn],
        }),
        { event: "refunded" }
      )

      expect(corrections).toEqual([
        {
          kind: "credit_note",
          ref: "ref_1",
          reason: "rto",
          request: { kind: "refund", amount_paise: 159_800, returned: { ordli_saree: 1 } },
        },
      ])
    })

    it("gives the reason return for another received return, counting the pieces of every received return", () => {
      const corrections = taxCorrections(
        facts({
          refunds: [{ id: "ref_1", amount_paise: paise(35_000), created_at: at("2026-10-20") }],
          returns: [
            {
              id: "return_1",
              received_at: at("2026-10-10"),
              items: [{ item_id: "ordli_hanging", quantity: 1, reason: "changed_mind" }],
            },
            {
              id: "return_2",
              received_at: at("2026-10-12"),
              items: [
                { item_id: "ordli_hanging", quantity: 1, reason: null },
                { item_id: "ordli_saree", quantity: 1, reason: "damaged" },
              ],
            },
          ],
        }),
        { event: "refunded" }
      )

      expect(corrections).toEqual([
        expect.objectContaining({
          reason: "return",
          request: {
            kind: "refund",
            amount_paise: 35_000,
            returned: { ordli_hanging: 2, ordli_saree: 1 },
          },
        }),
      ])
    })

    it("judges each refund by the returns received before it was made", () => {
      const corrections = taxCorrections(
        facts({
          refunds: [
            { id: "ref_before", amount_paise: paise(10_000), created_at: at("2026-10-01") },
            { id: "ref_after", amount_paise: paise(149_800), created_at: at("2026-10-06") },
          ],
          returns: [rtoReturn],
        }),
        { event: "refunded" }
      )

      expect(corrections).toEqual([
        {
          kind: "credit_note",
          ref: "ref_before",
          reason: "refund",
          request: { kind: "refund", amount_paise: 10_000, returned: {} },
        },
        {
          kind: "credit_note",
          ref: "ref_after",
          reason: "rto",
          request: { kind: "refund", amount_paise: 149_800, returned: { ordli_saree: 1 } },
        },
      ])
    })

    it("leaves the refunds of a cancelled order to its cancellation, whose own credit note takes back what the invoice has left", () => {
      expect(
        taxCorrections(
          facts({
            canceled_at: at("2026-11-02"),
            shipped: false,
            refunds: [{ id: "ref_1", amount_paise: paise(159_800), created_at: at("2026-11-02") }],
            answered: ["order_1"],
          }),
          { event: "refunded" }
        )
      ).toEqual([])
    })

    it("issues nothing for an order with no issued invoice: never invoiced, or cancelled with its invoice", () => {
      const refunds = [{ id: "ref_1", amount_paise: paise(10_000), created_at: at("2026-10-01") }]
      expect(taxCorrections(facts({ refunds, invoice: null }), { event: "refunded" })).toEqual([])
      expect(
        taxCorrections(
          facts({ refunds, invoice: { status: "cancelled", issued_at: at("2026-10-05") } }),
          {
            event: "refunded",
          }
        )
      ).toEqual([])
    })
  })

  describe("a return received", () => {
    it("credits what came back of an invoiced order nobody paid for, reason rto, as its own return", () => {
      const corrections = taxCorrections(facts({ captured: false, returns: [rtoReturn] }), {
        event: "return_received",
        return_id: "return_rto",
      })

      expect(corrections).toEqual([
        {
          kind: "credit_note",
          ref: "return_rto",
          reason: "rto",
          request: { kind: "unpaid_return", returned: { ordli_saree: 1 } },
        },
      ])
    })

    it("leaves a paid order's return to the refund that follows it", () => {
      expect(
        taxCorrections(facts({ returns: [rtoReturn] }), {
          event: "return_received",
          return_id: "return_rto",
        })
      ).toEqual([])
    })

    it("does nothing for a return already answered, or for an order with no issued invoice", () => {
      const unpaid = { captured: false, returns: [rtoReturn] }
      const trigger = { event: "return_received", return_id: "return_rto" } as const
      expect(taxCorrections(facts({ ...unpaid, answered: ["return_rto"] }), trigger)).toEqual([])
      expect(taxCorrections(facts({ ...unpaid, invoice: null }), trigger)).toEqual([])
    })
  })

  // The store's own cases (ADR 0171): the courier can bring an unpaid order back in two boxes, or the
  // operator receive it in two goes, and Medusa keeps one return.
  describe("a return received in more than one go", () => {
    const trigger = { event: "return_received", return_id: "return_rto" } as const
    const refs = (pieces: number, answered: string[], credited: number | null) =>
      taxCorrections(
        facts({
          captured: false,
          returns: [{ ...rtoReturn, items: [{ ...rtoReturn.items[0]!, quantity: pieces }] }],
          answered,
          pieces_credited: credited === null ? null : { ordli_saree: credited },
        }),
        trigger
      ).map((correction) => correction.kind === "credit_note" && correction.ref)

    it("gets a note for the pieces of each go, once", () => {
      expect(refs(1, [], 0)).toEqual(["return_rto"])
      expect(refs(1, ["return_rto"], 1)).toEqual([])
      expect(refs(2, ["return_rto"], 1)).toEqual(["return_rto:2"])
      expect(refs(2, ["return_rto", "return_rto:2"], 2)).toEqual([])
      expect(refs(3, ["return_rto", "return_rto:2"], 2)).toEqual(["return_rto:3"])
    })

    it("gets one note when both goes were in before the first event was handled", () => {
      expect(refs(2, [], 0)).toEqual(["return_rto"])
      expect(refs(2, ["return_rto"], 2)).toEqual([])
    })

    it("is left alone where a note can't be read", () => {
      expect(refs(2, ["return_rto"], null)).toEqual([])
    })

    it("is missing its note from the return's last change on", () => {
      const order = {
        ...facts({ captured: false, returns: [rtoReturn], answered: ["return_rto"] }),
        credited: null,
      }
      const second = { ...order, pieces_credited: { ordli_saree: 0 } }
      expect(correctionsMissing(second)).toEqual([{ since: rtoReturn.received_at }])
      expect(correctionsMissing({ ...order, pieces_credited: { ordli_saree: 1 } })).toEqual([])
    })
  })

  // The store's own cases (ADR 0144): an invoice a credit note already corrects is never cancelled,
  // since the register would then carry a note's tax taken back against a supply nobody reported.
  describe("an order cancelled after a credit note", () => {
    const refunded = {
      canceled_at: at("2026-10-08"),
      shipped: false,
      refunds: [{ id: "ref_1", amount_paise: paise(50_000), created_at: at("2026-10-06") }],
    }

    it("keeps an invoice a refund's note corrects issued on a cancel in its month, and credits what it has left", () => {
      expect(
        taxCorrections(facts({ ...refunded, answered: ["ref_1"] }), { event: "canceled" })
      ).toEqual([
        {
          kind: "credit_note",
          ref: "order_1",
          reason: "cancellation",
          request: { kind: "cancellation" },
        },
      ])
    })

    it("cancels the invoice when the cancel is handled before the refund, and the refund then asks nothing", () => {
      expect(taxCorrections(facts(refunded), { event: "canceled" })).toEqual([
        { kind: "cancel_invoice" },
      ])
      expect(
        taxCorrections(
          facts({ ...refunded, invoice: { status: "cancelled", issued_at: at("2026-10-05") } }),
          { event: "refunded" }
        )
      ).toEqual([])
    })
  })
})
