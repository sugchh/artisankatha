import {
  REFUND_REASONS,
  REFUND_WORKING_DAYS,
  formatINR,
  paidInCashSentence,
  paise,
} from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Link, Text } from "react-email"

import { linkStyle, paragraph } from "./parts"
import type { EmailTemplate } from "."

// The refund of a payment that couldn't become an order (ADR 0138), sent once Razorpay has
// accepted the refund. Its words follow why. The bag or its address changed while the shopper paid,
// so the bag waits for them and the email links to it. The bag became a cash order (ADR 0205), whose
// email has a subject of its own. The pieces had gone by the time the payment came. Or the store
// couldn't make the order, though the bag was as it was and the pieces were there (ADR 0190), so the
// email links to the bag again. It names the amount, where it goes back and how long a refund can
// take, and apologises once, but for a shopper who chose cash themselves. It never says the money is
// refunded: the job says so only once a later read finds the refund processed.

const Data = z.object({
  first_name: z.string(),
  amount_paise: z.number().int().positive(),
  /** How many pieces the payment was for. */
  pieces: z.number().int().positive(),
  reason: z.enum(REFUND_REASONS),
  /** The bag, for a shopper who can order what is in it, or null once it became an order. */
  bag_url: z.url({ protocol: /^https?$/ }).nullable(),
})

type Data = z.infer<typeof Data>

function words(data: Data, amount: string) {
  // "Asha, your payment …", or "Your payment …" for an address with no name.
  const opening = data.first_name ? `${data.first_name}, your` : "Your"
  const piece = data.pieces === 1 ? "piece" : "pieces"
  switch (data.reason) {
    case "paid_in_cash_instead": {
      const subject = "We're refunding your online payment"
      const lead = paidInCashSentence(paise(data.amount_paise))
      const heading = data.first_name ? `${subject}, ${data.first_name}` : subject
      return { subject, preheader: lead, heading, lead }
    }
    case "bag_changed":
      return {
        preheader: `Your bag changed while you paid, so we're refunding ${amount}.`,
        heading: "Your bag changed while you paid",
        lead: `${opening} bag or its delivery details changed while you were paying, so the ${amount} you paid no longer matched them. We're sorry.`,
      }
    case "unavailable":
      return {
        preheader: `We couldn't secure your ${piece}, so we're refunding ${amount}.`,
        heading: `We couldn't secure your ${piece}`,
        lead: `${opening} payment of ${amount} arrived after the ${piece} ${data.pieces === 1 ? "was" : "were"} no longer available, so we couldn't make it an order. We're sorry.`,
      }
    case "order_not_made":
      return {
        preheader: `We couldn't make your order, so we're refunding ${amount}.`,
        heading: "We couldn't make your order",
        lead: `${opening} payment of ${amount} reached us, but something went wrong on our side and we couldn't make your order. We're sorry.`,
      }
  }
}

export const paymentRefundedUnavailable: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => {
    const amount = formatINR(paise(data.amount_paise))
    const started = `We've started your ${amount} refund`
    const { subject = started, preheader, heading, lead } = words(data, amount)
    return {
      subject,
      preheader,
      heading,
      body: (
        <>
          <Text style={paragraph}>{lead}</Text>
          <Text style={paragraph}>
            We&apos;ve started a {amount} refund, back to the account you paid from. It should reach
            you within {REFUND_WORKING_DAYS}, often sooner.
          </Text>
          {data.bag_url && data.reason !== "unavailable" ? (
            <>
              <Text style={paragraph}>
                Your bag is as you left it. To order what&apos;s in it now, open it and press Pay
                again.
              </Text>
              <Text style={paragraph}>
                <Link href={data.bag_url} style={linkStyle}>
                  Open your bag
                </Link>
              </Text>
            </>
          ) : null}
        </>
      ),
    }
  },
}
