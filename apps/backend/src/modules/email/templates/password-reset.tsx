import { PASSWORD_LINK_MINUTES, RESET_LINK_PATH } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Link, Text } from "react-email"

import { linkStyle, paragraph } from "./parts"
import type { EmailTemplate } from "."

// The password link (ADR 0131): Medusa's reset token in the storefront's /reset-password/<token>,
// which moves it out of the address bar. The store's own reset route sends it straight through SES,
// so the token is never a notification row. It says how long the link works and that saving signs
// the account out everywhere else, and asks nothing of a shopper who didn't ask.

const Data = z.object({
  reset_url: z
    .url({ protocol: /^https?$/ })
    .refine(
      (url) => new URL(url).pathname.startsWith(`${RESET_LINK_PATH}/`),
      "a link to the password page"
    ),
})

type Data = z.infer<typeof Data>

export const passwordReset: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => ({
    subject: "Your link to set a new password",
    preheader: `It works once, within ${PASSWORD_LINK_MINUTES} minutes.`,
    heading: "Set a new password",
    body: (
      <>
        <Text style={paragraph}>You asked to set a new password for your account.</Text>
        <Text style={paragraph}>
          <Link href={data.reset_url} style={linkStyle}>
            Set a new password
          </Link>
        </Text>
        <Text style={paragraph}>
          The link works once, within {PASSWORD_LINK_MINUTES} minutes. Saving a new password signs
          you out on every other phone and computer.
        </Text>
        <Text style={paragraph}>
          If you didn&apos;t ask for this, ignore this email. Your password stays as it is.
        </Text>
      </>
    ),
  }),
}
