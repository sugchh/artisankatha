import {
  DELIVERY_DATE_TO_FOLLOW,
  formatDayWithWeekday,
  paymentSentence,
} from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import type { EmailTemplate } from "."
import { OrderEmailData } from "./order-data"
import {
  Action,
  EmailAddress,
  EmailItems,
  EmailTotals,
  Panel,
  Subheading,
  orderSummary,
  shouldReachYou,
} from "./order-parts"
import { paragraph } from "./parts"

// The shopper's confirmation of an order (ADR 0139), sent once on `order.placed` to the account
// that placed it, and greeting the account's first name: the pieces and the sums in the khadi
// panel, the delivery window frozen on the order and the address, how it was paid, and what
// happens next. Its pill opens the order on the account's page; the signed link that opens it
// without signing in comes with slice 68.

const Data = OrderEmailData.extend({
  /** The account's first name, which may be empty. */
  first_name: z.string(),
  order_url: z.url({ protocol: /^https?$/ }),
})

type Data = z.infer<typeof Data>

function preheader(data: Data): string {
  const arrival = data.promise
    ? `arriving by ${formatDayWithWeekday(data.promise.window_end)}`
    : "delivery date to follow"
  return `Order ${data.display_id}: ${orderSummary(data.items)}, ${arrival}.`
}

function delivery(promise: Data["promise"]): string {
  return promise
    ? `We'll send it out by ${formatDayWithWeekday(promise.dispatch_by)}, and it ${shouldReachYou(promise)}.`
    : DELIVERY_DATE_TO_FOLLOW
}

export const orderConfirmed: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => ({
    subject: `We've got your order ${data.display_id}`,
    preheader: preheader(data),
    heading: data.first_name ? `Thank you, ${data.first_name}` : "Thank you",
    body: (
      <>
        <Text style={paragraph}>
          We&apos;ve got order {data.display_id}. You can open it any time with the button at the
          end.
        </Text>
        <Panel>
          <EmailItems items={data.items} />
          <EmailTotals totals={data.totals} />
        </Panel>
        <Subheading>Delivery</Subheading>
        <Text style={paragraph}>{delivery(data.promise)}</Text>
        <EmailAddress address={data.address} />
        <Subheading>Payment</Subheading>
        <Text style={paragraph}>
          {paymentSentence(data.payment_method, data.totals.total_paise)}
        </Text>
        <Subheading>What happens next</Subheading>
        <Text style={paragraph}>
          We&apos;ll email you when it&apos;s on its way, with the courier&apos;s tracking. To
          cancel before it&apos;s packed, or to return something after it arrives, just reply to
          this email.
        </Text>
        <Action href={data.order_url}>See your order</Action>
      </>
    ),
  }),
}
