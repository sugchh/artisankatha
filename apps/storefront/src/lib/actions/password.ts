"use server"

import { EMAIL_MAX, PASSWORD_LENGTH, normalizeEmail } from "@artisankatha/shared"
import { redirect } from "next/navigation"

import { field } from "@/lib/account"
import type { GuardCode } from "@/lib/action-state"
import { safeReturnPath, signInRefusedPath } from "@/lib/auth-return-path"
import { clearTypedEmail, writeSessionToken, writeTypedEmail } from "@/lib/medusa/cookies"
import { isRateLimited, refusedAs } from "@/lib/medusa/request"
import { signInWithPassword } from "@/lib/password"
import type { SignInRefusal } from "@/lib/password-form"
import { reportFailure } from "@/lib/report"
import { moveBagToCustomer } from "@/lib/sign-in"

// Sign in's Server Function (ADR 0092), posted by its form's island. It keeps the email typed in
// its cookie first, so a refused form comes back with it. Each refusal goes back to Sign in by its
// key, with the page to return to; a failure that nobody refused on purpose is reported first. A
// sign-in keeps the session, moves an open bag to the customer and returns to where it started.

/** Sign in's form as read: the email as every call to Medusa has it, the password as typed. */
type SignInForm = Readonly<{ email: string; password: string; next: string }>

function signInFormOf(formData: FormData): SignInForm {
  const typed = formData.get("password")
  return {
    email: normalizeEmail(field(formData, "email")),
    // Read as typed: a password keeps its spaces.
    password: typeof typed === "string" ? typed : "",
    next: safeReturnPath(field(formData, "next")),
  }
}

/** Whether a form can go to Medusa: both fields, and neither longer than any account's. */
function isAskable({ email, password }: SignInForm): boolean {
  // Register's minimum isn't asked here: the rule for a new password can change later.
  const length = [...password].length
  return email !== "" && email.length <= EMAIL_MAX && length > 0 && length <= PASSWORD_LENGTH.max
}

// Medusa's own words for a wrong password and for an email with no account, until the store's
// route answers its code (lesson 88).
const MEDUSA_INVALID = "Invalid email or password"

/** Sign in's key for a refused sign-in, or `failed` for anything nobody refused on purpose. */
function signInRefusal(error: unknown): SignInRefusal {
  if (refusedAs(error, "invalid_credentials", MEDUSA_INVALID)) return "invalid_credentials"
  return isRateLimited(error) ? "rate_limited" : "failed"
}

/** Keeps the session, moves an open bag to the customer, and lets go of the typed email. */
async function startSession(token: string): Promise<void> {
  await writeSessionToken(token)
  await clearTypedEmail()
  try {
    await moveBagToCustomer(token)
  } catch (error) {
    // The shopper is signed in either way. The checkout claims the bag again.
    reportFailure("bag_transfer_failed", error)
  }
}

/** Where a posted form goes: back where it started, signed in, or to Sign in with its refusal. */
async function pathAfterSignIn(form: SignInForm): Promise<string> {
  // An empty or overlong field gets a wrong password's words, before any call.
  if (!isAskable(form)) return signInRefusedPath(form.next, "invalid_credentials")
  let token: string | null
  try {
    token = await signInWithPassword(form.email, form.password)
  } catch (error) {
    const refusal = signInRefusal(error)
    if (refusal === "failed") reportFailure("sign_in_failed", error)
    return signInRefusedPath(form.next, refusal)
  }
  if (!token) return signInRefusedPath(form.next, "not_confirmed")
  await startSession(token)
  return form.next
}

/** What Sign in's form shows when its press gets no answer: the notice and the email typed. */
export type SignInFormState = Readonly<{
  ok: false
  code: GuardCode
  message: string
  email: string
}> | null

/** Sign in: the form on /login posts the email, the password and the page to return to. */
export async function signIn(_previous: SignInFormState, formData: FormData): Promise<never> {
  const form = signInFormOf(formData)
  // A cookie holds a few kilobytes: an email no account can have isn't kept, nor an older one.
  if (form.email.length <= EMAIL_MAX) await writeTypedEmail(form.email)
  else await clearTypedEmail()
  redirect(await pathAfterSignIn(form))
}
