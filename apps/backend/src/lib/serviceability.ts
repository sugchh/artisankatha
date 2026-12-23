import {
  BUSINESS,
  deliveryPromise,
  findIndianState,
  type Business,
  type CodBag,
  type IsoDate,
  type PaymentMode,
  type PincodeDTO,
} from "@artisankatha/shared"
import type {
  MedusaNextFunction,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import {
  ShiprocketError,
  shiprocketClient,
  type PostcodeDetails,
  type ShiprocketLookups,
} from "../modules/shiprocket/client"
import { readBag } from "./bag"
import { codOffer, type CodOfferInput, type ServiceabilityAnswer } from "./cod-offer"
import { Refusal } from "./errors"
import { storeSwitchesOf } from "./store-switches"
import { findWarehouse, type Query } from "./warehouse"

// The answer behind GET /store/pincodes/:pincode: the courier's postcode directory for the state
// and the district, its serviceability for the couriers, cash on delivery and their estimate, and
// the shared delivery promise for the dates. Served and cash on delivery are read from one answer,
// so a PIN code that couriers serve for prepaid parcels alone is served without cash, never
// unserved. A courier that can't be asked leaves paying online open and cash on delivery closed:
// a shopper paying online may go on without dates, and no cash order goes to a PIN code nobody
// vouched for. A cash order (cash.ts) and the start of a payment (refuseUnservedPins below) ask
// the same question through refuseUnservedBag, which refuses a PIN code nobody serves, and a cash
// order then applies the cash rules to its answer. The courier is asked through
// ShiprocketLookups, the client's seam in modules/shiprocket.

/** What the promise reads of a piece asked about: its longest dispatch lead time, if it states one. */
export type DispatchPiece = Readonly<{ dispatch_days_max: number | null }>

/** A delivery PIN code and the pieces asked about. */
type DeliveryAsk = Readonly<{ pincode: string; pieces: readonly DispatchPiece[] }>

/** What the courier is asked, and what its promise counts from. */
type DeliveryInput = Readonly<{
  pincode: string
  /** The warehouse's PIN code, where every parcel starts. */
  pickupPin: string
  /** The holidays the operator keeps in the store switches. */
  holidays: readonly IsoDate[]
  now: Date
  /** The longest dispatch lead time among the pieces, in dispatch days. */
  dispatchDaysMax: number
}>

export type PincodeLookupInput = DeliveryInput &
  Readonly<{
    mode: PaymentMode
    /**
     * The checkout's bag, when the lookup is for one: its pieces and its total, so cash on delivery
     * is the cash offer's answer and `cod_reason` names the rule that failed. The phone is the
     * form's to check and the placement's, since the lookup runs before it is saved. Without a
     * bag, cash on delivery is the courier's word and the business record's alone.
     */
    cod?: Pick<CodOfferInput, keyof CodBag | "cash_full">
  }>

// Every bag is asked about at the lightest courier slab: the parcel's own weight reaches Shiprocket
// only when Create shipment books it (ADR 0141).
export const DEFAULT_WEIGHT_SLAB_KG = 0.5

// A piece ready to ship leaves within 2 dispatch days: the promise's lead time when no piece is
// asked about, and its floor when one is.
export const READY_TO_SHIP_DISPATCH_DAYS_MAX = 2

/**
 * The dispatch lead time a promise counts for the pieces asked about: the longest among them,
 * never under the ready-to-ship lead time, so a piece made to order gets its own window and
 * nothing promises a dispatch sooner than the store's own floor.
 */
export function dispatchDaysMaxOf(pieces: readonly DispatchPiece[]): number {
  return pieces.reduce(
    (longest, piece) => Math.max(longest, piece.dispatch_days_max ?? 0),
    READY_TO_SHIP_DISPATCH_DAYS_MAX
  )
}

type Outcome<T> = T | "unavailable"

/**
 * A courier that can't be asked is an answer to give. Shiprocket refusing the store's API user is
 * the setup's fault, as settings left out are, and any other error is a bug: both go on up.
 */
async function askCourier<T>(call: Promise<T>): Promise<Outcome<T>> {
  try {
    return await call
  } catch (error) {
    if (!(error instanceof ShiprocketError)) throw error
    if (error.kind === "unavailable") return "unavailable"
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Shiprocket refused the store's API user: check SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD " +
        "(a # or a $ in the password needs the form .env.example shows), then restart the backend"
    )
  }
}

export async function lookupPincode(
  client: ShiprocketLookups,
  input: PincodeLookupInput,
  business: Business = BUSINESS
): Promise<PincodeDTO> {
  const [postcode, answer] = await Promise.all([
    askCourier(client.postcode(input.pincode)),
    askServiceability(client, input, business),
  ])
  return { ...placeOf(postcode), ...serviceOf(answer, input, business) }
}

/** The state and the district, as the store names a state; the directory's own word otherwise. */
function placeOf(
  postcode: Outcome<PostcodeDetails | null>
): Pick<PincodeDTO, "state_code" | "state_name" | "district_suggestion"> {
  if (postcode === "unavailable" || postcode === null) {
    return { state_code: null, state_name: null, district_suggestion: null }
  }
  const state = findIndianState(postcode.state)
  return {
    state_code: state?.code ?? null,
    state_name: state?.name ?? postcode.state,
    district_suggestion: postcode.district,
  }
}

async function askServiceability(
  client: ShiprocketLookups,
  input: DeliveryInput,
  business: Business = BUSINESS
): Promise<ServiceabilityAnswer> {
  const serviceability = await askCourier(
    client.serviceability({
      pickupPin: input.pickupPin,
      deliveryPin: input.pincode,
      weightKg: DEFAULT_WEIGHT_SLAB_KG,
    })
  )
  if (serviceability === "unavailable") {
    return { outcome: "unavailable", cod_available: false, promise: null }
  }
  if (!serviceability.serviceable) {
    return { outcome: "unserved", cod_available: false, promise: null }
  }
  return {
    outcome: "served",
    cod_available: serviceability.codAvailable,
    promise: serviceability.etd
      ? deliveryPromise({
          now: input.now,
          cutoffHourIst: business.dispatch.cutoff_hour_ist,
          dispatchDaysMax: input.dispatchDaysMax,
          etd: serviceability.etd,
          festiveBufferDays: business.dispatch.festive_buffer_days,
          holidays: input.holidays,
        })
      : null,
  }
}

// A lookup without a bag: no piece and no total for the cash rules to refuse.
const NO_BAG: CodBag = { pieces: [], amount_paise: 0 }

/**
 * The answer's service, cash on delivery and promise. A PIN code nobody serves is unserved either
 * way. Otherwise the cash offer's one verdict says whether cash is offered and why not, and paying
 * online goes on while the courier can't be asked.
 */
function serviceOf(
  answer: ServiceabilityAnswer,
  input: PincodeLookupInput,
  business: Business
): Pick<PincodeDTO, "serviceable" | "cod_available" | "cod_reason" | "promise"> {
  if (answer.outcome === "unserved") {
    return { serviceable: false, cod_available: false, cod_reason: null, promise: null }
  }
  const verdict = codOffer({ ...(input.cod ?? NO_BAG), serviceability: answer }, business)
  return {
    serviceable: answer.outcome === "served" || input.mode === "prepaid",
    cod_available: verdict.eligible,
    cod_reason: verdict.eligible ? null : verdict.reason,
    promise: answer.promise,
  }
}

type DispatchContext = Pick<DeliveryInput, "pickupPin" | "holidays"> &
  Readonly<{ warehouseId: string }>

/**
 * Where every parcel starts and the days nothing leaves: the warehouse's PIN code and the store
 * switches' holidays. A store without a warehouse, or whose warehouse has no PIN code, isn't set up
 * yet. Switches that can't be read count no holidays, with a line in the log (store-switches.ts).
 */
export async function readDispatchContext(query: Query): Promise<DispatchContext> {
  const [{ data: stores }, warehouse] = await Promise.all([
    query.graph({ entity: "store", fields: ["metadata"] }),
    findWarehouse(query),
  ])
  if (!warehouse) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The store has no warehouse: run setup-store"
    )
  }
  const pickupPin = warehouse.address.postal_code
  if (!pickupPin) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `The warehouse ${warehouse.name} has no PIN code: complete its address in Admin, Settings › Locations & Shipping`
    )
  }
  return {
    warehouseId: warehouse.id,
    pickupPin,
    holidays: storeSwitchesOf(stores[0]?.metadata, "request").dispatch_holidays,
  }
}

/**
 * The delivery check's question for a PIN code and the pieces asked about: from the warehouse, now,
 * past the store's holidays, for the longest dispatch lead time among the pieces.
 */
export async function deliveryInputFor(query: Query, ask: DeliveryAsk): Promise<DeliveryInput> {
  const { pickupPin, holidays } = await readDispatchContext(query)
  return {
    pincode: ask.pincode,
    pickupPin,
    holidays,
    now: new Date(),
    dispatchDaysMax: dispatchDaysMaxOf(ask.pieces),
  }
}

/**
 * The courier's answer for a bag's delivery PIN code, asked again at each press, so a changed
 * address gets its own answer, which the cash rules then read. A PIN code no courier serves is
 * refused with unserviceable_pincode, whichever way the shopper pays.
 */
export async function refuseUnservedBag(
  query: Query,
  ask: DeliveryAsk
): Promise<ServiceabilityAnswer> {
  const answer = await askServiceability(shiprocketClient(), await deliveryInputFor(query, ask))
  if (answer.outcome === "unserved") throw new Refusal("unserviceable_pincode")
  return answer
}

/**
 * Refuses to start a payment for a bag whose delivery PIN code no courier serves, with
 * unserviceable_pincode, before Razorpay is asked for an order: no parcel goes there, whichever
 * way the shopper pays. Paying online needs nothing else of the courier, so while Shiprocket can't
 * be asked the payment goes on. A cash session meets the whole cash rule when its order is placed.
 * A bag without an address the checkout writes, none yet or one with a PIN code off the shared
 * rule, has no PIN code to ask about: nothing goes to Shiprocket, and the order hook refuses the
 * bag (ADR 0099).
 */
export async function refuseUnservedPins(
  req: MedusaStoreRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "payment_collection",
    fields: ["cart.id"],
    filters: { id: req.params.id },
  })
  const cartId = data[0]?.cart?.id
  if (!cartId) return next()
  const { address, pieces } = await readBag(query, cartId)
  if (address) await refuseUnservedBag(query, { pincode: address.postal_code, pieces })
  next()
}
