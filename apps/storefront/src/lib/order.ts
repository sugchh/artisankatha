import { RAZORPAY, addressLines, toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

import { landmarkOf } from "@/lib/addresses"
import { StoreAddress } from "@/lib/checkout"
import { toPayments, type Payment } from "@/lib/payment"

/** One line of an order: a piece, how many of it, and what they cost together. */
export type OrderLine = Readonly<{ id: string; title: string; quantity: number; total: Paise }>

/** An order as its page shows it. Every amount is Medusa's. */
export type Order = Readonly<{
  /** The number that a shopper reads, and that the operator finds in Admin. */
  number: number
  /** Where the order's money stands. */
  money: "due" | "paid" | "online" | "cancelled"
  lines: readonly OrderLine[]
  /** How many pieces the lines hold. */
  count: number
  subtotal: Paise
  delivery: Readonly<{ name: string; fee: Paise }>
  total: Paise
  /** Where the parcel goes, one line of text for each line of the address. */
  address: readonly string[]
  /** How the order is paid, or null when the store has no name for it. */
  payment: string | null
}>

/** One line of a Store API order. Its total is in rupees. */
const StoreLine = z.object({
  id: z.string(),
  title: z.string(),
  product_title: z.string().nullish(),
  quantity: z.number(),
  total: z.number(),
})

/** The part of a Store API order that its page is made from. Its amounts are in rupees. */
export const StoreOrder = z.object({
  display_id: z.number().optional(),
  status: z.string(),
  payment_status: z.string(),
  item_total: z.number(),
  shipping_total: z.number(),
  total: z.number(),
  items: z.array(StoreLine).nullish(),
  shipping_address: StoreAddress.nullish(),
  shipping_methods: z.array(z.object({ name: z.string() })).nullish(),
  payment_collections: z
    .array(z.object({ payments: z.array(z.object({ provider_id: z.string() })).optional() }))
    .nullish(),
})

type StoreOrder = z.infer<typeof StoreOrder>

// A Medusa order's id: "order_" and 26 capital letters and digits.
const ORDER_ID = /^order_[0-9A-Z]{26}$/

/** Whether a text from an address bar can be an order's id. */
export function isOrderId(text: string): boolean {
  return ORDER_ID.test(text)
}

/** A part that the read must ask for. Medusa drops a field that it doesn't take, with no error. */
function asked<Part>(part: Part | null | undefined, name: string): Part {
  if (part === null || part === undefined) throw new Error(`The order's read must ask for ${name}.`)
  return part
}

// What Medusa says of a payment that the operator captured, also when money went back later.
const PAID = ["captured", "partially_refunded", "refunded"]

/** Where an order's money stands. The operator captures a cash payment when the cash has come. */
function moneyOf(order: StoreOrder, payment: Payment | undefined): Order["money"] {
  if (order.status === "canceled") return "cancelled"
  // Medusa makes such an order only when Razorpay holds the money, so nothing is due at the door.
  if (payment?.id === RAZORPAY) return "online"
  return PAID.includes(order.payment_status) ? "paid" : "due"
}

/** An order's address as its parcel's label shows it, with the state's name and the phone in groups. */
function labelOf(address: StoreAddress): string[] {
  const lines = addressLines({
    first_name: address.first_name ?? "",
    last_name: address.last_name ?? "",
    address_1: address.address_1 ?? "",
    address_2: address.address_2 ?? "",
    landmark: landmarkOf(address),
    city: address.city ?? "",
    province: address.province ?? "",
    postal_code: address.postal_code ?? "",
    phone: address.phone ?? "",
  })
  return lines.filter((line) => line.trim() !== "")
}

/** Turns an order from the Store API into the order that its page shows. */
export function toOrder(order: StoreOrder): Order {
  const lines = asked(order.items, "items").map((item) => ({
    id: item.id,
    title: item.product_title ?? item.title,
    quantity: item.quantity,
    total: toPaise(item.total),
  }))
  const method = asked(order.shipping_methods?.[0], "shipping_methods")
  const payments = asked(order.payment_collections, "payment_collections").flatMap(
    (collection) => collection.payments ?? []
  )
  const [payment] = toPayments(payments.map(({ provider_id }) => ({ id: provider_id })))
  return {
    number: asked(order.display_id, "display_id"),
    money: moneyOf(order, payment),
    lines,
    count: lines.reduce((sum, { quantity }) => sum + quantity, 0),
    subtotal: toPaise(order.item_total),
    delivery: { name: method.name, fee: toPaise(order.shipping_total) },
    total: toPaise(order.total),
    address: labelOf(asked(order.shipping_address, "shipping_address")),
    payment: payment?.record ?? null,
  }
}
