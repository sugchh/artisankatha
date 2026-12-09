import { z } from "zod"

import { normalizeEmail } from "../auth"

// Sign in's body, as the backend parses it before any password is checked (ADR 0093). The email
// comes out trimmed and in lower case, as Register keeps it, so one address counts as one email
// in the limit and finds one sign-in. The password stays as typed: its spaces are part of it.
// Forgot and Reset join this file with slice 53.
export const SignInBody = z.object({
  email: z.string().transform(normalizeEmail).pipe(z.string().min(1)),
  password: z.string(),
})

export type SignInBodyOutput = z.output<typeof SignInBody>
