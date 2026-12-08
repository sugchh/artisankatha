"use server"

import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { askedSignIn, type AskedSignIn } from "@/lib/account"
import { clearSession, writeSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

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
