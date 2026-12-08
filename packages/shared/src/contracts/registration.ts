import { z } from "zod"

import { isEmail, normalizeEmail } from "../auth"

// Register's body, as the backend parses it on Medusa's own POST /auth/customer/emailpass/register
// (ADR 0089). The email comes out trimmed and in lower case, and passes the one email check that
// Register also uses, so the two apps can't disagree on an address. The password stays as typed:
// its spaces are part of it. The emailed code and the security check join in round 3.
export const RegisterBody = z.object({
  email: z
    .string()
    .transform(normalizeEmail)
    .refine(isEmail, "Enter an email, like name@example.com."),
  password: z.string(),
})

export type RegisterBodyOutput = z.output<typeof RegisterBody>
