import { APP_ENVS } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import { paragraph } from "./parts"
import type { EmailTemplate } from "."

// The email that npm run email:check sends (src/scripts/email-check.ts): proof that the backend
// reaches SES and that the frame looks right in a real inbox, before any order sends one.
export const emailCheck: EmailTemplate<{ app_env: (typeof APP_ENVS)[number] }> = {
  data: z.object({ app_env: z.enum(APP_ENVS) }),
  compose: ({ app_env }) => ({
    subject: "ArtisanKatha's email works",
    preheader: `A check from the store's ${app_env} backend, through Amazon SES.`,
    heading: "Email works",
    body: (
      <>
        <Text style={paragraph}>
          The store's {app_env} backend sent this through Amazon SES. Its order and account emails
          will come the same way, in this frame.
        </Text>
        <Text style={paragraph}>Nothing to do: you can delete this email.</Text>
      </>
    ),
  }),
}
