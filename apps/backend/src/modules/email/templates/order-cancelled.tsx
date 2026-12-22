import { REFUND_WORKING_DAYS, formatINR, orderNumber, paise } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import type { EmailTemplate } from "."
import { ShopperOrderEmailData } from "./order-data"
import { EmailItems, EmailOrderLink, Panel } from "./order-parts"
import { paragraph } from "./parts"

// The cancelled email (ADR 0144), laid out as DESIGN.md's order emails are: what was paid goes
// back, or there is nothing to pay, and the pieces that won't be sent sit in the khadi panel. Its
// pill is the order's signed link, which opens the order without signing in for 7 days and says so
// under it (ADR 0145).

const Data = ShopperOrderEmailData.extend({
  /**
   * What the order's refunds give back in all. Medusa's cancel refunds whatever an earlier refund
   * left, so after a cancel it is everything paid: nought for a cash order, which nobody paid yet.
   */
  refund_paise: z.number().int().nonnegative().transform(paise),
})

type Data = z.infer<typeof Data>

export const orderCancelled: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => {
    const refund = formatINR(data.refund_paise)
    const refunded = data.refund_paise > 0
    return {
      subject: `We've cancelled your order ${orderNumber(data.display_id)}`,
      preheader: refunded
        ? `Nothing will be sent. Your ${refund} goes back to the account you paid from.`
        : "Nothing will be sent, and there's nothing to pay.",
      heading: data.first_name
        ? `Your order is cancelled, ${data.first_name}`
        : "Your order is cancelled",
      body: (
        <>
          <Text style={paragraph}>
            We&apos;ve cancelled order {orderNumber(data.display_id)}, so nothing will be sent.
            {refunded ? null : " There's nothing to pay."}
          </Text>
          {refunded ? (
            <Text style={paragraph}>
              We&apos;ve started a refund of everything you paid, {refund}, back to the account you
              paid from. It should reach you within {REFUND_WORKING_DAYS}, often sooner.
            </Text>
          ) : null}
          <Panel>
            <EmailItems items={data.items} />
          </Panel>
          <EmailOrderLink href={data.order_url} />
        </>
      ),
    }
  },
}
