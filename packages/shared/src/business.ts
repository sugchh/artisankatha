import { paise, type Paise } from "./money"

// The business record: the facts about the business that the store's rules read, kept once, in
// the repo. Only its cash-on-delivery part exists so far. The rest comes with the store set up from
// the record (slice 26).

export type Business = Readonly<{
  /** Cash on delivery: whether the store offers it, and the most an order may come to. */
  cod: Readonly<{ enabled: boolean; max_order_paise: Paise }>
}>

export const BUSINESS: Business = {
  // Up to ₹5,000, far below the ₹2 lakh that a business may take in cash (Income-tax Act, s. 269ST).
  cod: { enabled: true, max_order_paise: paise(500_000) },
}
