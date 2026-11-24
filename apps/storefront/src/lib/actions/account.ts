"use server"

import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { askedAccount, type AskedAccount } from "@/lib/account"
import { writeSessionToken } from "@/lib/medusa/cookies"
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
    const session = await auth.login("customer", "emailpass", { email, password })
    if (typeof session !== "string") throw new Error("Medusa asked for one more sign-in step.")
    return session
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
