import {
  AddressInput,
  addressLines,
  cashRefusedAlone,
  customerMessage,
  deliveryWindowSentence,
  formatINR,
  paise,
  type CodOfferVerdict,
  type Paise,
  type PaymentMode,
  type PaymentProvider,
  type PincodeDTO,
} from "@artisankatha/shared"
import { z } from "zod"

import {
  EMPTY_ADDRESS_VALUES,
  addressValuesOf,
  sameAddress,
  valuesOfKept,
  type AddressValues,
  type SavedAddress,
} from "@/lib/addresses"
import type { Customer } from "@/lib/data/account"
import {
  notServed,
  notServedSentence,
  servedSentence,
  type DeliveryTone,
} from "@/lib/delivery-check"

/** A saved address as its choice at the checkout names it: the name, the rest in one line, and its PIN code. */
export type SavedChoice = Readonly<{ id: string; name: string; line: string; pincode: string }>

/** Who checks out, which the form shows as text, and the addresses their account keeps. */
export type CheckoutAccount = Readonly<{
  name: string
  email: string
  /** The saved addresses, the default first. */
  saved: readonly SavedChoice[]
  /** The saved address chosen as the page opens, or null for a new address. */
  chosen: string | null
}>

/** What each section a phone folds says: the email and the number, and the address in one line. */
export type FinishedSections = Readonly<{
  contact: readonly string[] | null
  address: string | null
}>

/** The rule a press of Pay reads an address by. The account's email is the account's, so it isn't checked. */
export const TypedAddress = AddressInput.omit({ email: true })

/**
 * The total the page showed, which Place order sends in whole paise (ADR 0100). Null for a form
 * that sent none, such as one from a page left open since before the checkout sent it.
 */
export function shownTotal(formData: FormData): Paise | null {
  const total = formData.get("total")
  return typeof total === "string" && /^\d+$/.test(total) ? paise(Number(total)) : null
}

/**
 * The way to pay a form posts, by the shared provider names ("razorpay", "cod"), as the PIN code
 * route names it: cash on delivery, or else paying online.
 */
export function paymentModeOf(posted: FormDataEntryValue | null): PaymentMode {
  return posted === ("cod" satisfies PaymentProvider) ? "cod" : "prepaid"
}

/** A press's answer when the bag comes to another total than the page showed: Place order's, or Pay's. */
export function totalChanged(now: Paise, provider: PaymentProvider = "cod") {
  const button = provider === "cod" ? "Place order" : "Pay"
  const message = `Your total is now ${formatINR(now)}. Check it, then press ${button} again.`
  return { code: "total_changed", message } as const
}

/** The heading of the list of what to fix: "Fix 2 things to continue". */
export function problemsHeading(count: number): string {
  return `Fix ${count} ${count === 1 ? "thing" : "things"} to continue`
}

/** A Store API address: a cart's, an order's or an account's. Medusa answers null for an empty field. */
export const StoreAddress = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  phone: z.string().nullish(),
  address_1: z.string().nullish(),
  address_2: z.string().nullish(),
  city: z.string().nullish(),
  province: z.string().nullish(),
  postal_code: z.string().nullish(),
  // Medusa's address has no field for a landmark, so the store keeps it here.
  metadata: z.unknown().optional(),
})

export type StoreAddress = z.infer<typeof StoreAddress>

/** The part of a Store API cart that says whose it is and where it goes. */
export const StoreCheckout = z.object({
  customer_id: z.string().nullish(),
  shipping_address: StoreAddress.nullish(),
})

type StoreCheckout = z.infer<typeof StoreCheckout>

/** The address that a cart keeps, for the customer whose cart it is. Anyone else gets null. */
export function savedAddress(cart: StoreCheckout, customerId: string): AddressValues | null {
  const kept = cart.shipping_address
  // A new cart's address names the country and nothing else, so a first line means a saved one.
  if (cart.customer_id !== customerId || !kept?.address_1) return null
  return valuesOfKept(kept)
}

/**
 * What the checkout opens with: the address the bag holds, chosen among the saved ones when the
 * account keeps it, or else in a new address's fields; with none, the default. A new address starts
 * with the account's name, shown above it. The number is the bag's, or else the account's, or else
 * the chosen address's, so an account without one isn't asked for it at every order. The PIN code
 * the page opens with is the chosen address's, or else the new address's.
 */
export function checkoutChoice(
  held: AddressValues | null,
  customer: Pick<Customer, "name" | "email" | "firstName" | "lastName" | "phone">,
  saved: readonly SavedAddress[]
): Readonly<{ account: CheckoutAccount; defaults: AddressValues; pincode: string }> {
  const chosen = held
    ? saved.find(({ fields }) => sameAddress(fields, held))
    : (saved.find(({ isDefault }) => isDefault) ?? saved[0])
  const start = held && !chosen ? held : EMPTY_ADDRESS_VALUES
  const defaults = {
    ...start,
    first_name: start.first_name || customer.firstName,
    last_name: start.last_name || customer.lastName,
    phone: held?.phone || customer.phone || chosen?.fields.phone || "",
  }
  const choices = saved.map(({ id, fields }) => {
    const [name = "", ...lines] = addressLines({ ...fields, landmark: fields.landmark || null })
    // The phone, the label's last line, is the contact's.
    const line = lines.slice(0, -1).filter(Boolean).join(", ")
    return { id, name, line, pincode: fields.postal_code }
  })
  return {
    account: {
      name: customer.name,
      email: customer.email,
      saved: choices,
      chosen: chosen?.id ?? null,
    },
    defaults,
    pincode: chosen?.fields.postal_code ?? defaults.postal_code,
  }
}

/**
 * What the bag holds of the shopper's details, for a phone's folded cards (DESIGN.md, Finished
 * section). Only a press of Pay writes the cart's address, after the rule accepts it, so the cards
 * read it back through the same rule. Nothing is finished while the bag holds no address that passes.
 */
export function finishedSections(held: AddressValues | null, email: string): FinishedSections {
  const kept = held && TypedAddress.safeParse(held)
  if (!kept?.success) return { contact: null, address: null }
  const lines = addressLines(kept.data)
  return { contact: [email, lines.at(-1) ?? ""], address: lines.slice(0, -1).join(", ") }
}

/** Where a press of Pay sends the parcel, and what it keeps in the account. */
export type AddressChoice = Readonly<{
  /** The fields the shared rule reads: a saved address's with the number typed, or those typed. */
  fields: AddressValues
  /** True for a saved address, of which only the number is a field on the page. */
  isSaved: boolean
  /** A new address that Save to my addresses keeps, and the account doesn't keep yet. */
  saveAddress: boolean
  /** The number typed, for an account without one, while Save to my addresses is ticked. */
  savePhone: boolean
}>

/**
 * What a press of Pay chose: a saved address comes by its id alone, and is read from the account.
 * Answers "gone" for an id the account no longer keeps.
 */
export function chooseAddress(
  form: FormData,
  {
    customer,
    saved,
  }: Readonly<{ customer: Pick<Customer, "phone">; saved: readonly SavedAddress[] }>
): AddressChoice | "gone" {
  const typed = addressValuesOf(form)
  const id = form.get("address_id")
  if (id) {
    const chosen = saved.find((address) => address.id === id)
    if (!chosen) return "gone"
    const fields = { ...chosen.fields, phone: typed.phone }
    return { fields, isSaved: true, saveAddress: false, savePhone: false }
  }
  const ticked = form.get("save_address") === "on"
  const known = saved.some(({ fields }) => sameAddress(fields, typed))
  return {
    fields: typed,
    isSaved: false,
    saveAddress: ticked && !known,
    savePhone: ticked && !customer.phone,
  }
}

/**
 * The Delivery panel's sentence for a PIN code's answer with its tone, and the PIN field's own line.
 */
export type DeliverySentence = Readonly<{ tone: DeliveryTone; text: string; note: string }>

/**
 * The Delivery panel's sentence for the PIN code route's answer: the day the order leaves and the
 * days it arrives when the courier gave them, that the date follows while it gave none, or that
 * the PIN code isn't served. `note` is the PIN field's own line, the refusal or that the PIN code
 * is served, so the answer is in view under the field that a phone's keyboard leaves showing.
 */
export function deliverySentence(pincode: string, answer: PincodeDTO): DeliverySentence {
  if (notServed(answer)) {
    const text = notServedSentence(pincode)
    return { tone: "danger", text, note: text }
  }
  const note = servedSentence(pincode)
  return {
    tone: answer.promise ? "success" : "info",
    text: `${note} ${deliveryWindowSentence(answer.promise)}`,
    note,
  }
}

/** What cash on delivery needs first: a PIN code that a courier serves. */
const COD_NEEDS_SERVED_PIN = "Cash on delivery needs a PIN code we deliver to."

/** Whether cash on delivery is offered for the bag, and why not when it isn't. */
export type CodChoice =
  Readonly<{ offered: true; reason: null }> | Readonly<{ offered: false; reason: string }>

/** Whether cash on delivery is offered for the bag at the PIN code, and why not when it isn't. */
export function codChoice(answer: PincodeDTO): CodChoice {
  if (notServed(answer)) return { offered: false, reason: COD_NEEDS_SERVED_PIN }
  if (answer.cod_available) return { offered: true, reason: null }
  return {
    offered: false,
    reason: customerMessage(answer.cod_reason ?? "cod_unavailable_at_pincode"),
  }
}

/** Why it isn't, in words that send nobody to pay online, for a shopper who can't (ADR 0204). */
function codAlone(answer: PincodeDTO): string | undefined {
  if (notServed(answer)) return COD_NEEDS_SERVED_PIN
  if (answer.cod_available) return undefined
  return cashRefusedAlone(answer.cod_reason ?? "cod_unavailable_at_pincode")
}

/**
 * A PIN code's answer as the checkout's island shows it: the courier's state and district for the
 * fields, the Delivery panel's sentence and cash on delivery. The page writes it for a saved PIN
 * code before the first paint, and the lookup for each PIN code the shopper types.
 */
export type DeliveryLookupAnswer = Readonly<{
  ok: true
  pincode: string
  state_code: string | null
  district: string | null
  serviceable: boolean
  delivery: DeliverySentence
  cod: CodChoice
  /**
   * Why cash isn't offered, without a word of paying online: the page chooses it while that is closed,
   * which can change after the answer came.
   */
  codAlone?: string | undefined
}>

/** The island's answer for a PIN code, from the PIN code route's. */
export function lookupAnswer(pincode: string, answer: PincodeDTO): DeliveryLookupAnswer {
  return {
    ok: true,
    pincode,
    state_code: answer.state_code,
    district: answer.district_suggestion,
    serviceable: !notServed(answer),
    delivery: deliverySentence(pincode, answer),
    cod: codChoice(answer),
    codAlone: codAlone(answer),
  }
}

/**
 * Why cash on delivery isn't chosen yet before a PIN code is answered: the bag's own refusal,
 * which no PIN code changes, or else that the PIN code decides it. The refusal sends the shopper to pay
 * online only while they can (`canPayOnline`, ADR 0204).
 */
export function codBeforePin(offer: CodOfferVerdict, canPayOnline = true): string {
  if (offer.eligible) return "Enter your PIN code to see if cash on delivery is available."
  return canPayOnline ? customerMessage(offer.reason) : cashRefusedAlone(offer.reason)
}
