import { z } from "zod"

import { AVAILABILITY_STATES } from "../catalogue/availability"
import { repeatable } from "./query"

// GET /store/availability (ADR 0137): the live state of up to 48 variants as the viewer sees them:
// stock less Medusa's reservations less the live payment holds of other shoppers, so the viewer's
// own hold (the optional `cart_id`) never counts against them. A variant the catalogue doesn't show
// (unpublished, kept back by the publish gate, unknown) is left out of the answer, so no route
// describes a hidden piece.

export const AVAILABILITY_MAX_VARIANTS = 48

export const AvailabilityQuery = z.object({
  variant_id: repeatable(AVAILABILITY_MAX_VARIANTS, 100).refine((ids) => ids.length > 0, {
    message: "Name at least one variant",
  }),
  cart_id: z.string().trim().min(1).max(100).optional(),
})
export type AvailabilityQueryInput = z.output<typeof AvailabilityQuery>

export const AvailabilityResponse = z.object({
  variants: z.array(
    z.object({
      variant_id: z.string(),
      state: z.enum(AVAILABILITY_STATES),
      available_quantity: z.int().nonnegative(),
    })
  ),
})
export type AvailabilityDTO = z.output<typeof AvailabilityResponse>
