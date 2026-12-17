import { z } from "zod"

import { OrderViewResponse } from "./order-view"

// The signed-in account's own routes (ADR 0136), each behind Medusa's own check on
// /store/customers/me, so the customer is always the token's.

// GET /store/customers/me/sign-in-methods (ADR 0134): the ways the account signs in, read from
// every sign-in that names it. Your details shows Google, connected or not, and a Password row only
// for an account that has a password.
export const SignInMethodsResponse = z.object({
  sign_in_methods: z.object({ google: z.boolean(), password: z.boolean() }),
})

export type SignInMethodsDTO = z.infer<typeof SignInMethodsResponse>

/** The route's answer for the providers of the account's sign-ins (`emailpass` is the password). */
export const toSignInMethodsDto = (providers: readonly string[]): SignInMethodsDTO => ({
  sign_in_methods: {
    google: providers.includes("google"),
    password: providers.includes("emailpass"),
  },
})

/** How many orders a page of Your orders holds. */
export const ACCOUNT_ORDERS_PAGE_SIZE = 10

// GET /store/customers/me/orders?page=: one page of the account's orders, newest first, each as
// its order page shows it, so a card and its page say the same about an order. `has_older` says
// whether a later page holds more.
export const AccountOrdersQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
})

export type AccountOrdersQueryInput = z.output<typeof AccountOrdersQuery>

const AccountOrder = z.object({ id: z.string(), order: OrderViewResponse })

export const AccountOrdersResponse = z.object({
  orders: z.array(AccountOrder).max(ACCOUNT_ORDERS_PAGE_SIZE),
  has_older: z.boolean(),
})

export type AccountOrderDTO = z.infer<typeof AccountOrder>
export type AccountOrdersDTO = z.infer<typeof AccountOrdersResponse>

// POST /store/customers/me/google (ADR 0136): Connect Google on Your details. The storefront sends
// it with the shopper's session, and the body carries the token Medusa answered for the Google
// sign-in the shopper just made. The backend joins that sign-in to the account when Google's
// verified email is the account's own, whoever hosts the address: the shopper proved the account
// with its session, and the Google account in the same browser.
export const GoogleConnectBody = z.object({ token: z.string().min(1).max(4096) }).strict()

export type GoogleConnectBodyInput = z.infer<typeof GoogleConnectBody>
