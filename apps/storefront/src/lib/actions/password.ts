"use server"

import {
  EMAIL_MAX,
  PASSWORD_LENGTH,
  isEmail,
  normalizeEmail,
  passwordProblem,
} from "@artisankatha/shared"
import { redirect } from "next/navigation"

import { field } from "@/lib/account"
import type { GuardCode } from "@/lib/action-state"
import { safeReturnPath, signInRefusedPath } from "@/lib/auth-return-path"
import { readAccount, readForAccount } from "@/lib/data/account"
import { DETAILS_PATH, passwordStepPath } from "@/lib/details-form"
import {
  clearTypedEmail,
  findResetToken,
  markLinkDone,
  writeResetToken,
  writeSessionToken,
  writeTypedEmail,
} from "@/lib/medusa/cookies"
import { isRateLimited, isUnauthorized, refusalCode } from "@/lib/medusa/request"
import {
  requestPasswordReset,
  resetClaimsOf,
  saveNewPassword,
  signInWithPassword,
} from "@/lib/password"
import {
  RESET_PATH,
  SIGN_IN_REFUSALS,
  forgotPath,
  resetRefusedPath,
  type ForgotRefusal,
  type ResetRefusal,
  type SignInRefusal,
} from "@/lib/password-form"
import { refusalOf } from "@/lib/register-form"
import { reportFailure } from "@/lib/report"
import { moveBagToCustomer } from "@/lib/sign-in"

// Sign in, Forgot and Reset's Server Functions (ADR 0092, ADR 0131). Sign in's is posted by its
// form's island, the other two by forms drawn on the server. Sign in and Forgot keep the email
// typed in its cookie first, so a refused form and Forgot's answer come back with it. Each refusal
// goes back to its page by its key; a failure that nobody refused on purpose is reported first. A
// sign-in keeps the session, moves an open bag to the customer and returns to where it started.
// Forgot gives one answer whatever the email. Your details' Change password makes the same request
// for the account's own email, and comes back to Your details (ADR 0136). Reset checks the shared
// rule for the link's email before the backend spends the link, saves the password, which signs
// the account out everywhere, and signs the shopper in on this device with it. It saves through the
// link its own form was drawn for, whichever was opened last. A link it saved through, or that the
// backend refused, is marked as done with and stays in its cookie, so the page says what became of it
// (ADR 0196).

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

/** Sign in's key for a refused sign-in: its code when Sign in has words for it, else `failed`. */
function signInRefusal(error: unknown): SignInRefusal {
  const key = refusalOf(SIGN_IN_REFUSALS, refusalCode(error))
  return key ?? (isRateLimited(error) ? "rate_limited" : "failed")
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

/** Forgot's key for a refused request. */
function forgotRefusal(error: unknown): ForgotRefusal {
  if (refusalCode(error) === "turnstile_failed") return "turnstile_failed"
  if (isRateLimited(error)) return "rate_limited"
  reportFailure("password_link_failed", error)
  return "failed"
}

/** Asks the backend for a password link: why it was refused, or `sent` once it went. */
async function requestLink(email: string, turnstileToken: string): Promise<ForgotRefusal | "sent"> {
  try {
    await requestPasswordReset({ email, turnstileToken })
  } catch (error) {
    return forgotRefusal(error)
  }
  return "sent"
}

/** Where a request for a link goes: the one answer, or back to Forgot with its refusal. */
async function pathAfterRequest(email: string, turnstileToken: string): Promise<string> {
  if (!isEmail(email)) return forgotPath("email_invalid")
  return forgotPath(await requestLink(email, turnstileToken))
}

/** Send the link: the form on /forgot-password. */
export async function requestReset(formData: FormData): Promise<void> {
  const email = normalizeEmail(field(formData, "email"))
  if (email.length <= EMAIL_MAX) await writeTypedEmail(email)
  // The security check's token, empty where the page shows no check (ADR 0135).
  redirect(await pathAfterRequest(email, field(formData, "turnstile_token")))
}

/**
 * Change password: the Password row on Your details posts the security check's token. The link goes
 * to the account's own email, never one the form names.
 */
export async function changePassword(formData: FormData): Promise<void> {
  const { email } = await readForAccount(DETAILS_PATH, readAccount)
  redirect(passwordStepPath(await requestLink(email, field(formData, "turnstile_token"))))
}

/** Back to Reset, about the link its form was for: another tab may have opened another one since. */
async function backToReset(token: string | null, refusal?: ResetRefusal): Promise<string> {
  await writeResetToken(token)
  return refusal ? resetRefusedPath(refusal) : RESET_PATH
}

/** Where a new password goes: the account signed in on this device, or back to Reset. */
async function pathAfterReset(token: string, email: string, password: string): Promise<string> {
  const problem = passwordProblem(password, email)
  if (problem) return backToReset(token, `password_${problem}`)
  try {
    await saveNewPassword(token, password)
  } catch (error) {
    if (!isUnauthorized(error)) {
      reportFailure("password_save_failed", error)
      return backToReset(token, "failed")
    }
    // Refused for good: the page keeps the link, and says what became of it (ADR 0196).
    await markLinkDone(token)
    return backToReset(token)
  }
  await markLinkDone(token)
  let session: string | null
  try {
    session = await signInWithPassword(email, password)
  } catch (error) {
    reportFailure("sign_in_failed", error)
    return "/login"
  }
  if (!session) return "/login"
  await startSession(session)
  return "/account"
}

/** Save password: the form on /reset-password. */
export async function saveResetPassword(formData: FormData): Promise<void> {
  const token = await findResetToken(field(formData, "link"))
  const link = token ? resetClaimsOf(token, Date.now() / 1000) : null
  if (!token || !link) redirect(await backToReset(token))
  // Read as typed: a password keeps its spaces.
  const typed = formData.get("password")
  redirect(await pathAfterReset(token, link.email, typeof typed === "string" ? typed : ""))
}
