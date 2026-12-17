import { z } from "zod"

import { signInRefusedPath } from "@/lib/auth-return-path"
import { googleAnswerPath } from "@/lib/details-form"

// The cookie that ties Google's answer to the browser that started the sign-in (ADR 0134). Medusa
// keeps a sign-in's state for 20 minutes, so the cookie lasts as long. It is Lax, since Google
// sends the shopper back from its own site, and a Strict cookie never rides a navigation from
// another site. It keeps why the sign-in started too: to sign in, or Your details' Connect Google,
// which joins Google to the account signed in (ADR 0136). Only the server reads this module: the
// browser's code reads `auth-return-path.ts`, which brings no zod with it.

/** Why a Google sign-in started: to sign in, or Connect Google on Your details. */
export const GOOGLE_INTENTS = ["sign-in", "connect"] as const

export type GoogleIntent = (typeof GOOGLE_INTENTS)[number]

/** What /login/google keeps for its callback: Google's state, the path to return to, and why. */
export const StartedSignIn = z.object({
  state: z.string().min(1),
  returnTo: z.string(),
  intent: z.enum(GOOGLE_INTENTS),
})

export type StartedSignIn = z.infer<typeof StartedSignIn>

/** The Google sign-in cookie: its name, and the flags a browser keeps it under for 20 minutes. */
export function googleSignInCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_google" : "ak_google",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 20 * 60 },
  } as const
}

/** Connect Google's link: /login/google as a connect run, back to Your details (ADR 0136). */
export const GOOGLE_CONNECT_PATH = "/login/google?intent=connect"

/** Why a Google sign-in started, read from its address: one this store knows, else a sign-in. */
export function googleIntentOf(value: string | null): GoogleIntent {
  return GOOGLE_INTENTS.find((intent) => intent === value) ?? "sign-in"
}

/**
 * Where a Google run that didn't finish goes: a connect run back to Your details with its line, a
 * sign-in to Sign in with its one line, keeping the path to return to.
 */
export function googleRefusedPath({
  intent,
  returnTo,
}: Pick<StartedSignIn, "intent" | "returnTo">): string {
  return intent === "connect" ? googleAnswerPath("failed") : signInRefusedPath(returnTo)
}
