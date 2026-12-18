import { EMAIL_CODE } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"
import type { CSSProperties } from "react"

import { paragraph, text } from "./parts"
import { EMAIL_COLOURS, EMAIL_RADII } from "./theme"
import type { EmailTemplate } from "."

// The code that finishes creating an account (ADR 0130): the code in a khadi box, how long it
// works, and what to do if the shopper didn't ask. The `email-otp` provider renders it and sends it
// straight through SES, so it is never a notification row, and the code stays out of the subject
// and the inbox's preview. The code is the thing to use, so the email has no link.

const Data = z.object({
  code: z.string().regex(new RegExp(`^\\d{${EMAIL_CODE.digits}}$`)),
  /** How long the code works. */
  minutes: z.number().int().positive(),
})

type Data = z.infer<typeof Data>

const codeBox: CSSProperties = {
  ...text,
  display: "inline-block",
  margin: "12px 0",
  padding: "16px 24px",
  backgroundColor: EMAIL_COLOURS.khadi,
  borderRadius: EMAIL_RADII.md,
  fontSize: "32px",
  fontWeight: 700,
  letterSpacing: "8px",
  lineHeight: "40px",
}

export const emailCode: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => ({
    subject: "Your code to finish signing up",
    preheader: `It works for ${data.minutes} minutes.`,
    heading: "Confirm your email",
    body: (
      <>
        <Text style={paragraph}>
          Enter this code on the page where you&apos;re creating your account.
        </Text>
        <Text style={codeBox}>{data.code}</Text>
        <Text style={paragraph}>It works once, within {data.minutes} minutes.</Text>
        <Text style={paragraph}>
          If you didn&apos;t try to sign up, ignore this email. Nothing happens without the code.
        </Text>
      </>
    ),
  }),
}
