import { MedusaError, PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"

import { COD_PROVIDER_ID } from ".."
import CodPaymentProviderService from "../service"

// The cash-on-delivery provider (04 D.2 `cod` row, F.2): the payment module
// calls it at Medusa's payment seam, and it moves no money anywhere. The seam
// of these tests is the provider's cradle: the payment module's container,
// whose refund service is the one thing the provider reads, for the note the
// operator wrote on a refund. Medusa 2.21.1 calls `refundPayment` with the
// refund's id as the idempotency key and without the note (ADR-119).

type Refund = { id: string; note: string | null }

function provider(refunds: Refund[] = []) {
  const reads: { id: string; select: string[] }[] = []
  const refundService = {
    async retrieve(id: string, config: { select: string[] }) {
      reads.push({ id, select: config.select })
      const refund = refunds.find((candidate) => candidate.id === id)
      if (!refund) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Refund ${id} not found`)
      return refund
    },
  }
  return { cod: new CodPaymentProviderService({ refundService }), reads }
}

const refundOf = (cod: CodPaymentProviderService, refundId: string | undefined) =>
  cod.refundPayment({
    amount: 1499,
    data: {},
    ...(refundId ? { context: { idempotency_key: refundId } } : {}),
  })

describe("the cod payment provider", () => {
  it("is pp_cod_cod, the provider the India region offers for cash on delivery", () => {
    expect(CodPaymentProviderService.identifier).toBe("cod")
    expect(COD_PROVIDER_ID).toBe("pp_cod_cod")
  })

  it("starts a session with nothing to send anywhere and authorises it at once", async () => {
    const { cod } = provider()
    const session = await cod.initiatePayment({ amount: 1499, currency_code: "inr", data: {} })
    expect(session.id).toEqual(expect.any(String))
    expect(session.data).toEqual({})

    expect(await cod.authorizePayment({ data: {} })).toEqual({
      status: PaymentSessionStatus.AUTHORIZED,
      data: {},
    })
    expect(await cod.getPaymentStatus({ data: {} })).toEqual({
      status: PaymentSessionStatus.AUTHORIZED,
      data: {},
    })
  })

  it("is captured when the order is delivered, collecting nothing itself: the courier took the cash", async () => {
    const { cod } = provider()
    expect(await cod.capturePayment({ data: { kept: true } })).toEqual({ data: { kept: true } })
  })

  it("has no webhook", async () => {
    const { cod } = provider()
    expect(await cod.getWebhookActionAndData({ data: {}, rawData: "", headers: {} })).toEqual({
      action: PaymentActions.NOT_SUPPORTED,
    })
  })

  it("cancels, updates and deletes with nothing to undo anywhere", async () => {
    const { cod } = provider()
    expect(await cod.cancelPayment({ data: { kept: true } })).toEqual({ data: { kept: true } })
    expect(await cod.deletePayment({ data: { kept: true } })).toEqual({ data: { kept: true } })
    expect(
      await cod.updatePayment({ amount: 1499, currency_code: "inr", data: { kept: true } })
    ).toEqual({ data: { kept: true } })
    expect(await cod.retrievePayment({ data: { kept: true } })).toEqual({ kept: true })
  })

  it("records a refund the operator paid by UPI, moving no money, with the UTR from the refund's note", async () => {
    const { cod, reads } = provider([{ id: "ref_01", note: " 412345678901 " }])
    expect(await refundOf(cod, "ref_01")).toEqual({
      data: { method: "manual_upi", utr: "412345678901" },
    })
    expect(reads).toEqual([{ id: "ref_01", select: ["note"] }])

    const { cod: lettered } = provider([{ id: "ref_02", note: "HDFCR52026100312345" }])
    expect(await refundOf(lettered, "ref_02")).toEqual({
      data: { method: "manual_upi", utr: "HDFCR52026100312345" },
    })
  })

  it("refuses a refund whose note is anything but a UTR, so no UPI id or bank detail is recorded", async () => {
    const notes = [null, "", "asha@okaxis", "41234567890", "4".repeat(23), "4123 4567 8901"]
    for (const note of notes) {
      const { cod } = provider([{ id: "ref_bad", note }])
      const refused = await refundOf(cod, "ref_bad").catch((error: unknown) => error)
      expect(refused).toBeInstanceOf(MedusaError)
      expect((refused as MedusaError).type).toBe(MedusaError.Types.INVALID_DATA)
      expect((refused as MedusaError).message).toMatch(/UTR \(12 to 22 letters and digits\)/)
      if (note) expect((refused as MedusaError).message).not.toContain(note)
    }
  })

  it("refuses a refund it cannot tie to Medusa's refund record", async () => {
    const { cod } = provider()
    await expect(refundOf(cod, undefined)).rejects.toThrow(/refund/)
  })
})
