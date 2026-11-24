/** What a shopper gives to make an account. The names are Medusa's names for a customer's fields. */
export type AskedAccount = Readonly<{
  first_name: string
  last_name: string
  email: string
  password: string
}>

/** A password's length, in characters as typed. The old store's rule, and the owner's choice. */
export const PASSWORD_LENGTH = { min: 8, max: 128 } as const

/** The most letters a name holds, as on an address. */
export const NAME_MAX = 60

// The longest address that email allows.
const EMAIL_MAX = 254
// Something, an @, something, a dot and something more, with no space anywhere.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** One field of a form as text, trimmed. A missing field and a file are the empty text. */
export function field(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === "string" ? value.trim() : ""
}

/** The account that a form asks for, or null when a field is missing or out of bounds. */
export function askedAccount(form: FormData): AskedAccount | null {
  const first_name = field(form, "first_name")
  const last_name = field(form, "last_name")
  // Medusa compares emails letter for letter, so an email is lower case before it leaves here.
  const email = field(form, "email").toLowerCase()
  // A password is read as typed. Its spaces are part of it.
  const password = form.get("password")
  if (typeof password !== "string") return null

  const named = [first_name, last_name].every((name) => name !== "" && name.length <= NAME_MAX)
  const length = [...password].length
  if (!named || email.length > EMAIL_MAX || !EMAIL.test(email)) return null
  if (length < PASSWORD_LENGTH.min || length > PASSWORD_LENGTH.max) return null
  return { first_name, last_name, email, password }
}

/** What a shopper gives to sign in. */
export type AskedSignIn = Pick<AskedAccount, "email" | "password">

/** The sign-in that a form asks for, or null when a field is missing or too long. */
export function askedSignIn(form: FormData): AskedSignIn | null {
  const email = field(form, "email").toLowerCase()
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

// What Register and Sign in say when they refuse. The address carries a key, the page a sentence.
const REFUSALS: Readonly<Record<string, string>> = {
  details: "Check your name, your email and your password, then try again.",
  taken: "That email already has an account.",
  // One sentence for a wrong password and for an email with no account: a stranger learns nothing.
  signin: "That email and password don't match. Check both, then try again.",
}

/** The sentence for a refusal's key from the address, or null for a key that no page knows. */
export function refusalMessage(key: unknown): string | null {
  return typeof key === "string" && Object.hasOwn(REFUSALS, key) ? REFUSALS[key]! : null
}
