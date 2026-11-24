"use server"

import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { askedAccount, askedSignIn, type AskedAccount, type AskedSignIn } from "@/lib/account"
import { clearSession, writeSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** Makes the account in Medusa. Answers the shopper's token, or null when the email has an account. */
async function makeAccount({ email, password, ...names }: AskedAccount): Promise<string | null> {
  const { auth, store } = medusa()
  try {
    // Medusa keeps the password as a hash, and answers a token that names no customer yet.
    const token = await auth.register("customer", "emailpass", { email, password })
    // That token travels in this call's own headers. The client that every shopper shares keeps none.
    const bearer = { authorization: `Bearer ${token}` }
    await store.customer.create({ email, ...names }, { fields: "id" }, bearer)
    // A sign-in answers the token that names the new customer.
    return await sessionFor({ email, password })
  } catch (error) {
    if (error instanceof FetchError && error.status === 401) return null
    throw error
  }
}

/** Register: the form on /register posts a shopper's names, email and password. */
export async function register(formData: FormData): Promise<void> {
  const asked = askedAccount(formData)
  if (!asked) redirect("/register?error=details")

  const session = await makeAccount(asked)
  if (!session) redirect("/register?error=taken")

  await writeSessionToken(session)
  redirect("/account")
}

/** Asks Medusa whether an email and a password belong together. Answers the token, or null. */
async function sessionFor({ email, password }: AskedSignIn): Promise<string | null> {
  try {
    const session = await medusa().auth.login("customer", "emailpass", { email, password })
    if (typeof session !== "string") throw new Error("Medusa asked for one more sign-in step.")
    return session
  } catch (error) {
    // Medusa answers 401 in the same words for a wrong password and for an email with no account.
    if (error instanceof FetchError && error.status === 401) return null
    throw error
  }
}

/** Sign in: the form on /login posts a shopper's email and password. */
export async function signIn(formData: FormData): Promise<void> {
  const asked = askedSignIn(formData)
  const session = asked ? await sessionFor(asked) : null
  // Every refusal goes back under one key, so the page never says which of the two was wrong.
  if (!session) redirect("/login?error=signin")

  await writeSessionToken(session)
  redirect("/account")
}

/** Sign out: the button on /account posts here. The session and the bag go together. */
export async function signOut(): Promise<void> {
  await clearSession()
  redirect("/")
}
