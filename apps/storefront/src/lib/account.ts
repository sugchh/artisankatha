import { PASSWORD_LENGTH, normalizeEmail } from "@artisankatha/shared"

/** The most letters a name holds, as on an address. */
export const NAME_MAX = 60

/** The longest address that email allows. */
export const EMAIL_MAX = 254
// Something, an @, something, a dot and something more, with no space anywhere.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** One field of a form as text, trimmed. A missing field and a file are the empty text. */
export function field(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === "string" ? value.trim() : ""
}

/** Whether a text can be a name: something, and no more letters than a name holds. */
export function isName(text: string | undefined): boolean {
  return text !== undefined && text !== "" && text.length <= NAME_MAX
}

/** Whether a text can be an email: one plain address, no longer than email allows. */
export function isEmail(text: string): boolean {
  return text.length <= EMAIL_MAX && EMAIL.test(text)
}

/** What a shopper gives to sign in. */
export type AskedSignIn = Readonly<{ email: string; password: string }>

/** The sign-in that a form asks for, or null when a field is missing or too long. */
export function askedSignIn(form: FormData): AskedSignIn | null {
  const email = normalizeEmail(field(form, "email"))
  const password = form.get("password")
  if (typeof password !== "string") return null

  // Register's minimum isn't asked here: the rule for a new password can change later.
  const length = [...password].length
  if (email === "" || email.length > EMAIL_MAX) return null
  if (length === 0 || length > PASSWORD_LENGTH.max) return null
  return { email, password }
}

/** The session cookie for a site's address: its name, and the flags a browser keeps it under. */
export function sessionCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_jwt" : "ak_jwt",
    options: {
      httpOnly: true,
      sameSite: "lax",
      secure: https,
      path: "/",
      // Medusa's token ends after one day, so the cookie that holds it does too.
      maxAge: 24 * 60 * 60,
    },
  } as const
}

// A token from Medusa: three runs of letters, digits, - and _, with a dot between them.
const TOKEN = /^[\w-]+\.[\w-]+\.[\w-]+$/

/** Whether a text from a cookie can be a token. */
export function isToken(text: string): boolean {
  return TOKEN.test(text)
}

// What Sign in says when it refuses. The address carries a key, the page a sentence. Register
// keeps its own keys (register-form.ts).
const REFUSALS: Readonly<Record<string, string>> = {
  // One sentence for a wrong password and for an email with no account: a stranger learns nothing.
  signin: "That email and password don't match. Check both, then try again.",
}

/** The sentence for a refusal's key from the address, or null for a key that no page knows. */
export function refusalMessage(key: unknown): string | null {
  return typeof key === "string" && Object.hasOwn(REFUSALS, key) ? REFUSALS[key]! : null
}
