import {
  REFUND_WORKING_DAYS,
  formatINR,
  orderNumber,
  paise,
  refundOwedSentence,
  refundPartsSentence,
  refundSinceLine,
  refundSinceSentence,
} from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import type { EmailTemplate } from "."
import { ShopperOrderEmailData } from "./order-data"
import { EmailItems, EmailOrderLink, Panel } from "./order-parts"
import { paragraph } from "./parts"

// The cancelled email (ADR 0144), laid out as DESIGN.md's order emails are: what was paid goes
// back, or there is nothing to pay, and the pieces that won't be sent sit in the khadi panel. When
// Razorpay didn't take the refund, the email says that the money goes back and hasn't started yet: the
// store sends it by itself, and the refund email then says so (ADR 0191). What was marked as paid came
// by UPI, and the email says that it goes back that way, never that it went. Of an order of which some
// had gone back before it was cancelled, the email and its preview line name the two apart (ADR 0205).
// Its pill is the order's signed link, which opens the order without signing in for 7 days and says so
// under it (ADR 0145).

const Data = ShopperOrderEmailData.extend({
  /**
   * What the order's refunds give back in all. Medusa's cancel refunds whatever an earlier refund
   * left, so after a cancel it is everything paid: nought for a cash order, which nobody paid yet.
   */
  refund_paise: z.number().int().nonnegative().transform(paise),
  /** What of `refund_paise` had gone before the cancellation. An email from before ADR 0205 doesn't say. */
  earlier_paise: z.number().int().nonnegative().default(0).transform(paise),
  /** What was paid and hasn't started back yet. An email from before ADR 0191 doesn't say. */
  owed_paise: z.number().int().nonnegative().default(0).transform(paise),
  /** What had been marked as paid, and the operator still sends back by UPI. */
  by_upi_paise: z.number().int().nonnegative().transform(paise).optional(),
})

type Data = z.infer<typeof Data>

export const orderCancelled: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => {
    const { refund_paise: started, owed_paise: owed, by_upi_paise: by_upi } = data
    const since = data.earlier_paise > 0 && {
      paid: data.totals.total_paise,
      earlier: data.earlier_paise,
      started,
      owed,
      by_upi: by_upi ?? paise(0),
    }
    const refund = formatINR(started)
    const paid = started + owed + (by_upi ?? 0) > 0
    const cash = data.payment_method === "cod"
    // Of an order paid online whose money Razorpay never took, only what came by UPI goes back.
    const back =
      cash || started + owed === 0
        ? `${formatINR(paise(started + owed + (by_upi ?? 0)))} goes back to you by UPI`
        : `${formatINR(paise(started + owed))} goes back to the account you paid from${by_upi ? `, and ${formatINR(by_upi)} to you by UPI` : ""}`
    return {
      subject: `We've cancelled your order ${orderNumber(data.display_id)}`,
      preheader: since
        ? `Nothing will be sent. ${refundSinceLine(data.payment_method, since)}`
        : paid
          ? `Nothing will be sent. Your ${back}.`
          : "Nothing will be sent, and there's nothing to pay.",
      heading: data.first_name
        ? `Your order is cancelled, ${data.first_name}`
        : "Your order is cancelled",
      body: (
        <>
          <Text style={paragraph}>
            We&apos;ve cancelled order {orderNumber(data.display_id)}, so nothing will be sent.
            {paid ? null : " There's nothing to pay."}
          </Text>
          {since ? (
            <Text style={paragraph}>{refundSinceSentence(data.payment_method, since)}</Text>
          ) : paid && by_upi !== undefined ? (
            <Text style={paragraph}>
              {refundPartsSentence(data.payment_method, { started, owed, by_upi })}
            </Text>
          ) : owed > 0 ? (
            <Text style={paragraph}>
              {refundOwedSentence(data.payment_method, { started, owed })}
            </Text>
          ) : started > 0 && cash ? (
            <Text style={paragraph}>
              We&apos;ve sent everything you paid, {refund}, back to you by UPI.
            </Text>
          ) : started > 0 ? (
            <Text style={paragraph}>
              We&apos;ve started a refund of everything you paid, {refund}, back to the account you
              paid from. It should reach you within {REFUND_WORKING_DAYS}.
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
