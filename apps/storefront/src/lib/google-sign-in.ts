import { z } from "zod"

// The cookie that ties Google's answer to the browser that started the sign-in (ADR 0134). Medusa
// keeps a sign-in's state for 20 minutes, so the cookie lasts as long. It is Lax, since Google
// sends the shopper back from its own site, and a Strict cookie never rides a navigation from
// another site.

/** What /login/google keeps for its callback: Google's state, and the path to return to. */
export const StartedSignIn = z.object({ state: z.string().min(1), returnTo: z.string() })

export type StartedSignIn = z.infer<typeof StartedSignIn>

/** The Google sign-in cookie: its name, and the flags a browser keeps it under for 20 minutes. */
export function googleSignInCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_google" : "ak_google",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 20 * 60 },
  } as const
}
