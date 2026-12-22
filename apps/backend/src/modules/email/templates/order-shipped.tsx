import {
  PAYMENT_METHOD_NAMES,
  formatDayWithWeekday,
  formatINR,
  orderNumber,
} from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import type { EmailTemplate } from "."
import { ShopperOrderEmailData, WebUrl } from "./order-data"
import {
  Action,
  EmailAddress,
  EmailItems,
  EmailOrderLink,
  Panel,
  Subheading,
  orderSummary,
  shouldReachYou,
} from "./order-parts"
import { paragraph } from "./parts"

// The shipped email (ADR 0143), laid out as DESIGN.md's order emails are. Its pill is the courier's
// tracking page, so the order's signed link (ADR 0145), which opens the order without signing in
// for 7 days, is a neem link at 700 before it, with the days under it.

const Data = ShopperOrderEmailData.extend({ awb: z.string().min(1), tracking_url: WebUrl })

type Data = z.infer<typeof Data>

function preheader(data: Data): string {
  const arrival = data.promise
    ? `arriving by ${formatDayWithWeekday(data.promise.window_end)}`
    : "the date is on the tracking page"
  return `Order ${orderNumber(data.display_id)}: ${orderSummary(data.items)} with the courier, ${arrival}.`
}

function delivery(promise: Data["promise"]): string {
  return promise
    ? `It ${shouldReachYou(promise)}.`
    : "The courier's tracking page shows when it should reach you."
}

export const orderShipped: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => ({
    subject: `Your order ${orderNumber(data.display_id)} is on its way`,
    preheader: preheader(data),
    heading: data.first_name ? `On its way, ${data.first_name}` : "On its way",
    body: (
      <>
        <Text style={paragraph}>
          Order {orderNumber(data.display_id)} is with the courier. The tracking number is{" "}
          {data.awb}. You can follow the parcel any time with the button at the end.
        </Text>
        <Panel>
          <EmailItems items={data.items} />
        </Panel>
        <Subheading>Delivery</Subheading>
        <Text style={paragraph}>{delivery(data.promise)}</Text>
        <EmailAddress address={data.address} />
        {data.payment_method === "cod" ? (
          <>
            <Subheading>Payment</Subheading>
            <Text style={paragraph}>
              {PAYMENT_METHOD_NAMES.cod}. Please keep {formatINR(data.totals.total_paise)} ready for
              the courier when the parcel arrives.
            </Text>
          </>
        ) : null}
        <Subheading>Your order and invoice</Subheading>
        <Text style={paragraph}>
          Your tax invoice is on your order page, along with how the order is getting on. To return
          something after it arrives, reply to this email.
        </Text>
        <EmailOrderLink href={data.order_url} pill={false} />
        <Action href={data.tracking_url}>Track your parcel</Action>
      </>
    ),
  }),
}
