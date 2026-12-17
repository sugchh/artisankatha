import { CUSTOMER_SESSION_DAYS, NAME_MAX } from "@artisankatha/shared"
import { z } from "zod"

/** One field of a form as text, trimmed. A missing field and a file are the empty text. */
export function field(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === "string" ? value.trim() : ""
}

/** Whether a text can be a name: something, and no more letters than a name holds. */
export function isName(text: string | undefined): boolean {
  return text !== undefined && text !== "" && text.length <= NAME_MAX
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
      // The cookie ends when the token it holds does (ADR 0094).
      maxAge: CUSTOMER_SESSION_DAYS * 24 * 60 * 60,
    },
  } as const
}

// A token from Medusa: three runs of letters, digits, - and _, with a dot between them.
const TOKEN = /^[\w-]+\.[\w-]+\.[\w-]+$/

/** Whether a text from a cookie can be a token. */
export function isToken(text: string): boolean {
  return TOKEN.test(text)
}

// What the store reads in a token, unchecked: whose it is and when it ends. Its signature is the
// backend's to check on every call it carries.
const Claims = z.object({ actor_type: z.string(), actor_id: z.string(), exp: z.number() })

export type TokenClaims = z.infer<typeof Claims>

/** What a token carries, read and not checked. Throws for a text that isn't a token. */
export function tokenPayload(token: string): unknown {
  return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"))
}

/** A token's claims, read and not checked. Throws for a text that isn't one of Medusa's tokens. */
export function claimsOf(token: string): TokenClaims {
  return Claims.parse(tokenPayload(token))
}

/** The customer a token's claims name, or null when they name none, as before an account exists. */
export function customerIdOf(claims: TokenClaims): string | null {
  return claims.actor_type === "customer" && claims.actor_id ? claims.actor_id : null
}
