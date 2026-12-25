import { z } from "zod"

import type { Business } from "./business"
import { lintClaims } from "./catalogue/claims"
import { PaiseAmount } from "./contracts/paise"
import { IndianPin, findIndianState, normalizeIndianMobile } from "./india"

// The shape of each value in the business record. Only the record's test runs it (ADR 0125): a
// value out of shape then fails the check before it is merged, and nothing that a browser loads
// carries this file.

const line = z.string().trim().min(1)

/** An Indian mobile number as the record keeps every number: +91 and its ten digits. */
const mobile = z
  .string()
  .refine((value) => normalizeIndianMobile(value) === value, "+91 and ten digits")

const gstin = z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "a 15-character GSTIN")

/**
 * A sentence about the stall. No piece's facts stand behind it, so it claims nothing of a piece.
 */
const unclaimed = line.refine(
  (text) => lintClaims(text, null).length === 0,
  "a claim no fact supports"
)

export const BusinessV1 = z.object({
  trade_name: line,
  legal_name: line,
  project_of: line,
  gstin,
  registered_address: z
    .object({
      line1: line,
      line2: line.optional(),
      city: line,
      state: line,
      state_code: line,
      postal_code: IndianPin,
      country: z.literal("IN"),
    })
    .refine(({ state, state_code }) => findIndianState(state_code)?.name === state, {
      message: "the state's name and its ISO 3166-2 code, as the store's table has them",
      path: ["state_code"],
    }),
  grievance_officer: z.object({ name: line, designation: line, email: z.email(), phone: mobile }),
  legal_maker_line: line,
  support: z.object({ email: z.email(), phone: mobile, whatsapp: mobile, hours: line }),
  shipping: z.object({ flat_fee_paise: PaiseAmount, free_threshold_paise: PaiseAmount }),
  cod: z.object({ enabled: z.boolean(), max_order_paise: PaiseAmount }),
  // At least one of each: nought would close a way to pay to everybody.
  pay_limits: z.object({
    online_pieces: z.int().positive(),
    unpaid_holds_a_day: z.int().positive(),
    payments_back_a_day: z.int().positive(),
    open_cash_orders: z.int().positive(),
  }),
  returns: z.object({
    window_days: z.int().nonnegative(),
    changed_mind_pickup_fee_paise: PaiseAmount,
    refund_original_shipping_on_legal_floor: z.boolean(),
  }),
  cancellation_rule: line,
  dispatch: z.object({
    cutoff_hour_ist: z.int().min(0).max(23),
    festive_buffer_days: z.int().nonnegative(),
  }),
  merchandising: z.object({
    new_badge_days: z.int().nonnegative(),
    small_batch_show_count_max: z.int().nonnegative(),
  }),
  announcement: z.array(unclaimed).max(2),
  blurb: unclaimed,
  shiprocket_pickup_location: line,
}) satisfies z.ZodType<Business>
