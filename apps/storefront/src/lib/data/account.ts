import {
  AccountOrdersResponse,
  OrderViewResponse,
  STORE_FIELDS,
  SignInMethodsResponse,
  indianMobileDigits,
  type AccountOrderDTO,
  type OrderViewDTO,
  type SignInMethodsDTO,
} from "@artisankatha/shared"
import { redirect, unstable_rethrow } from "next/navigation"
import { cache } from "react"
import { z } from "zod"

import { savedAddresses, type SavedAddress } from "@/lib/addresses"
import { recheckSessionPath, signInPath } from "@/lib/auth-return-path"
import { StoreAddress } from "@/lib/checkout"
import { bearer, readSession, type Session } from "@/lib/data/session"
import { readSessionToken } from "@/lib/medusa/cookies"
import {
  READ_DEADLINE_MS,
  isNotFound,
  isRefusal,
  isUnauthorized,
  readStore,
  storePath,
} from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

/** The signed-in shopper: Medusa's id for them, how a page names them, their names and their number. */
export type Customer = Readonly<{
  id: string
  email: string
  name: string
  firstName: string
  lastName: string
  /** The ten digits, or the empty text for an account without a number. */
  phone: string
}>

/**
 * The signed-in account as its pages show it: its email, its names and the name they make, its
 * mobile number as Medusa keeps it, and its saved addresses, the default first.
 */
export type Account = Readonly<{
  email: string
  first_name: string
  last_name: string
  name: string
  phone: string | null
  addresses: readonly SavedAddress[]
}>

/** An address of the account, as Medusa's customer route answers it. */
const CustomerAddress = StoreAddress.extend({ id: z.string(), is_default_shipping: z.boolean() })

/** What the Store API answers for the signed-in customer, as far as the store reads it. */
const CustomerAnswer = z.object({
  customer: z.object({
    id: z.string(),
    email: z.string(),
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
    phone: z.string().nullish(),
    addresses: z.array(CustomerAddress),
  }),
})

// One read of Medusa's own customer route holds the account and its saved addresses (ADR 0136):
// the header, the menu's account row, the checkout and every account page in one render share it.
// React's cache compares its arguments by identity, so the read is kept by the token, a string.
const accountOf = cache(async (token: string): Promise<Account & Readonly<{ id: string }>> => {
  const { customer } = await readStore(
    CustomerAnswer,
    storePath`/store/customers/me`,
    { fields: STORE_FIELDS.customers.join(",") },
    bearer({ token })
  )
  const first_name = customer.first_name?.trim() ?? ""
  const last_name = customer.last_name?.trim() ?? ""
  return {
    id: customer.id,
    email: customer.email,
    first_name,
    last_name,
    name: [first_name, last_name].filter(Boolean).join(" "),
    phone: customer.phone ?? null,
    addresses: savedAddresses(customer.addresses),
  }
})

/** The signed-in shopper's account, read at request time, once in a render. */
export const readAccount = (session: Pick<Session, "token">): Promise<Account> =>
  accountOf(session.token)

/**
 * A read for the signed-in shopper, made for the page at `here`. Without a session the shopper goes
 * to Sign in, and comes back to `here` once signed in. A token Medusa refuses goes through
 * /login/ended, which drops it, then to Sign in and back (ADR 0094).
 */
export async function readForAccount<T>(
  here: string,
  read: (session: Session) => Promise<T>
): Promise<T> {
  const session = await readSession()
  if (!session) redirect(signInPath(here))
  try {
    return await read(session)
  } catch (error) {
    if (isUnauthorized(error)) redirect(recheckSessionPath(here))
    throw error
  }
}

/**
 * The account the session cookie's token names, or null when it holds none Medusa accepts, so
 * nobody is signed in. The read is the one the rest of the render shares.
 */
const readOwnAccount = cache(async () => {
  const token = await readSessionToken()
  if (!token) return null
  try {
    return await accountOf(token)
  } catch (error) {
    if (isUnauthorized(error)) return null
    throw error
  }
})

/** The signed-in shopper, or null when nobody is signed in. */
export const readCustomer = cache(async (): Promise<Customer | null> => {
  const account = await readOwnAccount()
  if (!account) return null
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    firstName: account.first_name,
    lastName: account.last_name,
    phone: indianMobileDigits(account.phone ?? ""),
  }
})

/**
 * Whether Medusa names the shopper the session is for: Sign in and Register send that shopper on
 * (ADR 0133). A read that fails counts as signed out, so the forms stay in reach while Medusa
 * doesn't answer. The header reports that failure, from the same read.
 */
export async function isSignedIn(): Promise<boolean> {
  try {
    return (await readCustomer()) !== null
  } catch {
    return false
  }
}

/** The addresses the signed-in shopper's account keeps, the default first, from the shared read. */
export async function readSavedAddresses(): Promise<readonly SavedAddress[]> {
  return (await readOwnAccount())?.addresses ?? []
}

/** The ways the signed-in account signs in, for Your details' rows. */
export async function readSignInMethods(
  session: Session
): Promise<SignInMethodsDTO["sign_in_methods"]> {
  const path = storePath`/store/customers/me/sign-in-methods`
  return (await readStore(SignInMethodsResponse, path, undefined, bearer(session))).sign_in_methods
}

/** An order on Your orders: its id, for its page's address, and its view. */
export type AccountOrder = AccountOrderDTO

/**
 * A page of the account's orders, newest first, each as its order page shows it, and whether a
 * later page holds older ones: one read of the store's own route (ADR 0136).
 */
export async function readAccountOrders(
  session: Session,
  page: number
): Promise<Readonly<{ orders: readonly AccountOrder[]; hasOlder: boolean }>> {
  const path = storePath`/store/customers/me/orders`
  const answer = await readStore(AccountOrdersResponse, path, { page }, bearer(session))
  return { orders: answer.orders, hasOlder: answer.has_older }
}

// A Medusa order's id: "order_" and 26 capital letters and digits.
const ORDER_ID = /^order_[0-9A-Z]{26}$/

/**
 * One of the account's orders as its page shows it, or null for an id that names none of its own.
 */
export async function readAccountOrder(session: Session, id: string): Promise<OrderViewDTO | null> {
  if (!ORDER_ID.test(id)) return null
  try {
    const path = storePath`/store/customers/me/orders/${id}`
    return await readStore(OrderViewResponse, path, undefined, bearer(session))
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
}

/**
 * The invoice's PDF of one of the account's orders, as the backend answers it, its body not yet
 * read, within the reads' deadline (ADR 0140). Null for whatever the backend refuses: an order with
 * no invoice yet, another account's, a session Medusa no longer takes. An id that names none of the
 * account's orders asks nothing. A read that asks for a PDF gets the SDK's raw Response, where one
 * that asks for JSON gets the parsed body.
 */
export async function readAccountInvoice(session: Session, id: string): Promise<Response | null> {
  if (!ORDER_ID.test(id)) return null
  try {
    const path = storePath`/store/customers/me/orders/${id}/invoice`
    return await medusa().client.fetch<Response>(path, {
      headers: { ...bearer(session), accept: "application/pdf" },
      signal: AbortSignal.timeout(READ_DEADLINE_MS),
    })
  } catch (error) {
    if (isRefusal(error)) return null
    throw error
  }
}

/** What the header's account link shows: the initial of the shopper's first name, and the name. */
export type HeaderAccount = Readonly<{ initial: string | null; firstName: string | null }>

/** A read of the signed-in shopper that failed, and was reported. */
const UNREAD = "unread"

/**
 * The signed-in shopper for a part of a page that shows without them when Medusa doesn't answer,
 * such as the header's account and an order page's email: null signed out, or UNREAD for a read
 * that failed otherwise. Read once in a render, so a failure is reported once, whichever part asks
 * first.
 */
const readCustomerOrUnread = cache(async (): Promise<Customer | null | typeof UNREAD> => {
  try {
    return await readCustomer()
  } catch (error) {
    // A render Next.js stops, such as the static shell's prerender, isn't a failed read.
    unstable_rethrow(error)
    reportFailure("account_read_failed", error)
    return UNREAD
  }
})

/**
 * The header's account: null signed out, or the first name's initial and the name as written. A
 * read that fails otherwise shows the account without a name, so the header never takes the page
 * down with it.
 */
export const readHeaderAccount = cache(async (): Promise<HeaderAccount | null> => {
  const customer = await readCustomerOrUnread()
  if (customer === UNREAD) return { initial: null, firstName: null }
  if (!customer) return null
  return { initial: initialOf(customer.firstName), firstName: customer.firstName || null }
})

/**
 * The address the order's emails go to: the signed-in account's (ADR 0139), from the read the
 * header shares. Null signed out, or when the read fails, so an order's page names no address.
 */
export const readAccountEmail = cache(async (): Promise<string | null> => {
  const customer = await readCustomerOrUnread()
  return customer === UNREAD ? null : (customer?.email ?? null)
})

/** The first letter of a name as a reader sees it, a whole grapheme, capitalised; null for none. */
function initialOf(name: string): string | null {
  const [first] = new Intl.Segmenter("en-IN", { granularity: "grapheme" }).segment(name)
  return first ? first.segment.toLocaleUpperCase("en-IN") : null
}
