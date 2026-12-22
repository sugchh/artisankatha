import { PAYMENT_METHOD_NAMES, formatINR, orderNumber } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"
import { Text } from "react-email"

import type { EmailTemplate } from "."
import { OrderEmailData } from "./order-data"
import { Action, EmailAddress, EmailItems, Panel, Subheading, orderPieces } from "./order-parts"
import { paragraph } from "./parts"

// The operator's alert of a new order (ADR 0139), in the shoppers' frame with plain working words,
// sent once on `order.placed` to ORDER_ALERT_EMAIL, so the operator learns of an order without
// watching Admin: how it was paid, with the reminder that a cash-on-delivery order is confirmed by
// phone before its shipment is created, the pieces in the panel, where they go, the shopper's
// email, and the order in Admin as its pill.

const Data = OrderEmailData.extend({ admin_url: z.url({ protocol: /^https?$/ }) })

type Data = z.infer<typeof Data>

export const ownerNewOrder: EmailTemplate<Data> = {
  data: Data,
  compose: (data) => {
    const total = formatINR(data.totals.total_paise)
    const method = PAYMENT_METHOD_NAMES[data.payment_method]
    return {
      subject: `New order ${orderNumber(data.display_id)}: ${total} to ${data.address.city}`,
      preheader: `${orderPieces(data.items)}, ${method.toLowerCase()}.`,
      heading: `New order ${orderNumber(data.display_id)}`,
      body: (
        <>
          <Text style={paragraph}>
            {method}, {total}.
            {data.payment_method === "cod"
              ? " Confirm the order by phone before you create the shipment."
              : " The payment is captured."}
          </Text>
          <Panel>
            <EmailItems items={data.items} />
          </Panel>
          <Subheading>Deliver to</Subheading>
          <EmailAddress address={data.address} />
          <Text style={paragraph}>{data.email}</Text>
          <Action href={data.admin_url}>Open the order in Admin</Action>
        </>
      ),
    }
  },
}
