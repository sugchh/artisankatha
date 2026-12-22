import {
  PAYMENT_PROVIDERS,
  REFUND_WORKING_DAYS,
  formatINR,
  orderNumber,
  paise,
} from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import { UTR } from "../../cod/service"
import type { EmailTemplate } from "."
import { WebUrl } from "./order-data"
import { EmailOrderLink } from "./order-parts"
import { paragraph } from "./parts"

// The refund email (ADR 0144): one for each refund the operator makes of an order's payment in
// Admin. It has no panel: a refund may be for some of the order's pieces, and the email names only
// its amount. Its pill is the order's signed link, which opens the order without signing in for 7
// days and says so under it (ADR 0145).

const Refund = {
  display_id: z.number().int().positive(),
  /** The account's first name, which may be empty. */
  first_name: z.string(),
  amount_paise: z.number().int().positive().transform(paise),
  order_url: WebUrl,
}

// A cash-on-delivery refund is the operator's UPI transfer, already made, and names its reference
// as the cash provider accepted it.
const Data = z.discriminatedUnion("payment_method", [
  z.object({
    ...Refund,
    payment_method: z.enum(PAYMENT_PROVIDERS).exclude(["cod"]),
    utr: z.null(),
  }),
  z.object({ ...Refund, payment_method: z.literal("cod"), utr: z.string().regex(UTR) }),
])

type Data = z.infer<typeof Data>

function words(data: Data) {
  const amount = formatINR(data.amount_paise)
  const order = `order ${orderNumber(data.display_id)}`
  const name = (heading: string) => (data.first_name ? `${heading}, ${data.first_name}` : heading)
  return data.payment_method === "cod"
    ? {
        subject: `We've sent your ${amount} refund for ${order}`,
        preheader: `${amount} sent to you by UPI. Its reference is ${data.utr}.`,
        heading: name("We've sent your refund"),
        lead: `We've sent ${amount} for ${order} to you by UPI. Its reference (UTR) is ${data.utr}, which your bank can look up.`,
      }
    : {
        subject: `We've started your ${amount} refund for ${order}`,
        preheader: `${amount} goes back to the account you paid from within ${REFUND_WORKING_DAYS}.`,
        heading: name("Your refund has started"),
        lead: `We've started a ${amount} refund for ${order}, back to the account you paid from. It should reach you within ${REFUND_WORKING_DAYS}, often sooner.`,
      }
}

export const refundInitiated: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => {
    const { subject, preheader, heading, lead } = words(data)
    return {
      subject,
      preheader,
      heading,
      body: (
        <>
          <Text style={paragraph}>{lead}</Text>
          <EmailOrderLink href={data.order_url} />
        </>
      ),
    }
  },
}
