import { z } from "zod"

import { claimsOf, customerIdOf } from "@/lib/account"
import { clientIpHeaders } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"

// Sign in with a password, through the store's route at Medusa's emailpass path, from the shopper's
// address, which the backend's limit counts (ADR 0093). The SDK's own login takes no headers, so
// this calls its fetch, as Register does. Slice 53 brings Forgot and Reset here.

const TokenAnswer = z.object({ token: z.string() })

/**
 * The session for an email and a password: Medusa's token when it names a customer, or null for a
 * sign-in whose account was never made (ADR 0092). A refusal throws Medusa's error, and a token
 * that isn't of Medusa's shape throws too, so Sign in reports it.
 */
export async function signInWithPassword(email: string, password: string): Promise<string | null> {
  const answer: unknown = await medusa().client.fetch("/auth/customer/emailpass", {
    method: "POST",
    body: { email, password },
    headers: await clientIpHeaders(),
  })
  const { token } = TokenAnswer.parse(answer)
  return customerIdOf(claimsOf(token)) ? token : null
}
