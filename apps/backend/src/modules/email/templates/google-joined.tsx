import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import { paragraph } from "./parts"
import type { EmailTemplate } from "."

// "You can now sign in with Google" (ADR 0134): sent once, when a Google sign-in with a password
// account's email has joined that account. It says what changed, that the password still works,
// and what to do if it wasn't the account holder: the Reply-To is the business record's support
// email. Nothing needs pressing, so it has no button.
const lead =
  "signed in with Google using this account's email, so Google is now a way into your account. Your password still works too."

export const googleJoined: EmailTemplate<{ first_name: string }> = {
  data: z.object({ first_name: z.string() }),
  compose: ({ first_name }) => ({
    subject: "You can now sign in with Google",
    preheader: "Your password still works too.",
    heading: "Google now signs you in",
    body: (
      <>
        <Text style={paragraph}>{first_name ? `${first_name}, you ${lead}` : `You ${lead}`}</Text>
        <Text style={paragraph}>
          If this wasn&apos;t you, reply to this email straight away and we&apos;ll help you secure
          your account.
        </Text>
      </>
    ),
  }),
}
