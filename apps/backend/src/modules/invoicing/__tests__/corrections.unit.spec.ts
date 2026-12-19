import type { Paise } from "@artisankatha/shared"

import { taxCorrections, type TaxFacts } from "../corrections"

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

describe("taxCorrections", () => {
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
