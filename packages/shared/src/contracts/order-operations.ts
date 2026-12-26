import { z } from "zod"

import { CREDIT_NOTE_REASONS } from "../gst"
import { FrozenPromiseV1 } from "../metadata"
import { PAYMENT_PROVIDERS } from "../payment"
import { PaiseAmount } from "./paise"

// The Order operations widget's routes (ADR 0141). POST /admin/orders/:id/shipments starts or
// resumes the order's shipment with the packed parcel, the e-way bill number once one is needed and,
// for cash on delivery, the operator's "Confirmed by phone". It and GET /admin/orders/:id/shipments
// answer what the widget shows. POST /admin/orders/:id/parcel-return opens the return of a parcel that
// came back (ADR 0192). POST /admin/orders/:id/refunds/:refund_id/send-again sends a refund again that
// Razorpay took and then failed (ADR 0199), and /dismiss in its place ends the reports of one that waits
// for the operator (ADR 0200). GET /admin/orders/:id/documents/:kind serves a tax document's PDF:
// the invoice, or a credit note named by its number (ADR 0144). The backend parses the body, the
// kind and the query with these schemas and types its answer with the DTO.

/**
 * Where a shipment stands: the steps before the fulfilment exists, in order, then the two courier
 * outcomes Medusa records nowhere. Shipped and delivered are the fulfilment's dates, never a stage.
 */
export const SHIPMENT_STAGES = [
  "draft",
  "order_created",
  "awb_assigned",
  "pickup_requested",
  "label_ready",
  "rto",
  "cancelled",
] as const

export type ShipmentStage = (typeof SHIPMENT_STAGES)[number]

// The parcel as packed, in the units of a variant's measures: whole grams and centimetres, each at
// least one, since Shiprocket refuses a side under half a centimetre and a parcel with no weight.
// The upper bounds keep a typo out.
const ParcelBody = z.object({
  weight_g: z.int().min(1).max(100_000),
  length_cm: z.int().min(1).max(500),
  width_cm: z.int().min(1).max(500),
  height_cm: z.int().min(1).max(500),
})

/** The e-way bill portal's number: twelve digits. */
const EwayBillNumber = z
  .string()
  .trim()
  .regex(/^\d{12}$/, "a 12-digit e-way bill number")

export const ShipmentBody = z.object({
  parcel: ParcelBody,
  /** Made from the issued invoice, for a consignment of ₹50,000 or more. */
  ewaybill_no: EwayBillNumber.optional(),
  /** The operator confirmed a cash-on-delivery order with the buyer by phone. */
  cod_confirmed: z.boolean().optional(),
})

/** What the widget sends. */
export type ShipmentBodyInput = z.input<typeof ShipmentBody>
/** What the route reads, the e-way bill number trimmed. */
export type ShipmentBodyOutput = z.output<typeof ShipmentBody>

/** The documents an order's PDFs are served for: its invoice and its credit notes. */
export const OrderDocumentKind = z.enum(["invoice", "credit_note"])

/**
 * Which of the order's documents of the kind: the one of this number, or the latest when none is
 * named, as an order may have several credit notes.
 */
export const OrderDocumentQuery = z.object({ number: z.string().trim().min(1).optional() })
/** What the document route reads, the number trimmed. */
export type OrderDocumentQueryInput = z.output<typeof OrderDocumentQuery>

const Refund = z.object({
  amount_paise: PaiseAmount,
  /** Razorpay's own word: pending, processed or failed. */
  status: z.string(),
  utr_or_arn: z.string().nullable(),
})

/** What a cancelled order has still to give back of a payment by Razorpay (ADR 0200). */
const StillToRefund = z.object({
  amount_paise: PaiseAmount,
  /** Whether the store goes on trying by itself. After 30 days it waits for the operator's Refund. */
  tries_again: z.boolean(),
})

/** A refund that Razorpay took and then failed, which waits for the operator's press (ADR 0199). */
const FailedRefund = z.object({
  /** Medusa's id of it. */
  id: z.string(),
  /** What of it is still to go. */
  amount_paise: PaiseAmount,
  /** A larger amount that went back from Razorpay's dashboard since, which may have been for it too. */
  beside_paise: PaiseAmount.optional(),
  /** When the operator dismissed it, so that Sentry says nothing more of it (ADR 0200). */
  dismissed_at: z.iso.datetime().optional(),
})

/** A refund pressed in Admin that never reached Razorpay, and waits for the operator (ADR 0200). */
const UnsentRefund = z.object({
  /** Medusa's id of it. */
  id: z.string(),
  amount_paise: PaiseAmount,
  /** When it was pressed. */
  asked_at: z.iso.datetime(),
  /** What went back from Razorpay's dashboard since, which may have been for it too. Left out when nothing did. */
  beside_paise: z.array(PaiseAmount).optional(),
})

const Invoice = z.object({
  number: z.string(),
  issued_at: z.iso.datetime(),
  status: z.enum(["issued", "cancelled"]),
})

const CreditNote = z.object({
  number: z.string(),
  issued_at: z.iso.datetime(),
  /** Why it corrects the invoice: a refund, a received return, a return to origin, or the order cancelled. */
  reason: z.enum(CREDIT_NOTE_REASONS),
  total_paise: PaiseAmount,
})

const Shipment = z.object({
  stage: z.enum(SHIPMENT_STAGES),
  /** The order's reference at Shiprocket: AK-<display id>, then -2 and on for a shipment made again. */
  reference: z.string(),
  awb: z.string().nullable(),
  ewaybill_no: z.string().nullable(),
  /** The step that failed and what Shiprocket said, until a resume passes it. */
  last_error: z.string().nullable(),
  /** The courier's last scan, as it worded it and when: none before the first (ADR 0143). */
  last_status: z.object({ label: z.string(), at: z.iso.datetime() }).nullable(),
})

const Fulfilment = z.object({
  awb: z.string().nullable(),
  tracking_url: z.string().nullable(),
  label_url: z.string().nullable(),
  shipped_at: z.iso.datetime().nullable(),
  delivered_at: z.iso.datetime().nullable(),
})

/**
 * The parcel the Create shipment dialog starts from, summed from the variants' measures; a measure
 * no variant states is empty.
 */
const ParcelPreset = z.object({
  weight_g: z.int().positive().nullable(),
  length_cm: z.int().positive().nullable(),
  width_cm: z.int().positive().nullable(),
  height_cm: z.int().positive().nullable(),
})

export const OrderOperationsResponse = z.object({
  display_id: z.number().int().positive(),
  /** When the order was cancelled, or null while it stands: a cancelled order has nothing to ship. */
  cancelled_at: z.iso.datetime().nullable(),
  payment: z.object({
    method: z.enum(PAYMENT_PROVIDERS),
    attempt_id: z.string().nullable(),
    razorpay_payment_id: z.string().nullable(),
    refunds: z.array(Refund),
  }),
  /** Left out when there is nothing. */
  still_to_refund: StillToRefund.optional(),
  /** Left out when there is none. */
  failed_refunds: z.array(FailedRefund).optional(),
  /** Left out when there is none. */
  unsent_refunds: z.array(UnsentRefund).optional(),
  promise: FrozenPromiseV1.nullable(),
  cod_confirmed_at: z.iso.datetime().nullable(),
  /** Cash on delivery not confirmed by phone yet: Create shipment asks for "Confirmed by phone". */
  cod_confirmation_required: z.boolean(),
  invoice: Invoice.nullable(),
  /** The credit notes issued against the invoice, oldest first. */
  credit_notes: z.array(CreditNote),
  /** The order's current shipment, or none before Create shipment. */
  shipment: Shipment.nullable(),
  /** The current shipment's fulfilment, once the label is ready and Medusa holds it. */
  fulfilment: Fulfilment.nullable(),
  /** What Create shipment does now: start, resume, or nothing for a cancelled or shipped order. */
  action: z.enum(["create", "resume"]).nullable(),
  /**
   * The pieces of a parcel that the courier brought back to the warehouse, until they are received (ADR
   * 0192). Left out for every other order.
   */
  came_back: z.object({ pieces: z.int().positive() }).optional(),
  parcel: ParcelPreset,
  /**
   * The consignment is worth ₹50,000 or more, by the invoice's total once it is issued, so the
   * booking waits for an e-way bill number.
   */
  ewaybill_required: z.boolean(),
})

export type OrderOperationsDTO = z.infer<typeof OrderOperationsResponse>

/** What Receive the parcel answers: Medusa's return of the pieces, which its Receive items goes on with. */
export const ParcelReturnResponse = z.object({ return_id: z.string() })

export type ParcelReturnDTO = z.infer<typeof ParcelReturnResponse>

/** What Send it again answers: what it sent. */
export const RefundSentAgainResponse = z.object({ amount_paise: PaiseAmount })

export type RefundSentAgainDTO = z.infer<typeof RefundSentAgainResponse>

/** What Dismiss answers: the refund that the operator is told of no more. */
export const RefundDismissedResponse = z.object({ id: z.string() })

export type RefundDismissedDTO = z.infer<typeof RefundDismissedResponse>
