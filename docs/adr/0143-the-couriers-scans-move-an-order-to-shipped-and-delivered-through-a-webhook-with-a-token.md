---
status: accepted
---

# The courier's scans move an order to shipped and delivered, through a webhook with a token

Slice 66 in round 3. Since lesson 126 (ADR 0141) Create shipment books the parcel, and the order then says Packed until the operator presses Mark as delivered in Admin. The old store let Shiprocket's scans move the order: Shiprocket calls a webhook for every scan, Picked up makes the order shipped with an email to the shopper, and a Delivered the courier's own tracking confirms makes it delivered. This store does the same, with the changes below.

## Where the scans come from on the Mac

- Shiprocket books nothing for this store until ordering opens (ADR 0141), so there are no real parcels to scan. On the Mac the scans come from the tests' fake Shiprocket: it records a scan and answers the body Shiprocket would send, and that body is posted to the backend with the token. No line of the store's code tells the fake from Shiprocket.
- The real webhook is saved in Shiprocket's panel (Settings, then API, then Webhooks) when ordering opens: the backend's address with `/webhooks/courier-events`, and the token. Shiprocket refuses an address that contains `shiprocket`, `kartrocket`, `sr` or `kr`, which is why the path names none of them.

## The route

- `POST /webhooks/courier-events` (`api/webhooks/courier-events/route.ts`). Its middlewares check the token first, then read the body (`api/webhooks/middlewares.ts`).
- Shiprocket's webhook carries no signature. The owner saves a token beside the address, and Shiprocket sends it in `x-api-key`. `requireCourierToken` (`lib/webhook-token.ts`) compares it with `SHIPROCKET_WEBHOOK_TOKEN` as SHA-256 digests in constant time. A call without it, with another, or while the store has no Shiprocket settings is answered 401, and no workflow runs. That is the one answer other than 200.
- The body is read through the shared `CourierEventBody` (`packages/shared/src/contracts/courier-events.ts`). Every field reads as text or a number, and anything else as none, so the parser never refuses an event Shiprocket sends. The label is `current_status`, or `shipment_status` when the event names no current one.
- The route runs `applyTrackingEventWorkflow` itself and answers 200 whatever happened, as Shiprocket asks of a webhook. It logs `courier event <outcome> awb=<awb>`. A failure is the error line `courier_event_failed awb=<awb> label=<label> cause=<the error's words>` for the operator, as a failed refund is `refund_failed`, until Sentry comes (lesson 136). Since ADR 0192 a scan that fails waits on its shipment, and the follow-up job takes it once it can.

## What one scan does

- Labels are read by their words in one spelling (`courierStatusFamily` in `modules/logistics/tracking.ts`): upper case, underscores as spaces. "PICKED UP" and "SHIPPED" are shipped, "DELIVERED" delivered, "RTO DELIVERED" returned to origin, "CANCELED", "CANCELLED" and "CANCELLED BEFORE DISPATCHED" cancelled. Every other label, "Undelivered" and "Out for delivery" among them, is only stored. Since ADR 0206 "RTO ACKNOWLEDGED" is returned to origin too, and the labels of a parcel on its way back keep when it turned round. Shiprocket's numeric ids differ between its endpoints, so they are never read.
- What a scan does is a pure function of the shipment row, its standing fulfilment and the scan (`planTrackingEvent`). A label that repeats the last status does nothing, unless the fulfilment has nothing of what it says (ADR 0192). Shipped runs Medusa's `createOrderShipmentWorkflow` once, handed back the fulfilment's own label, since Medusa replaces a shipped fulfilment's labels with the ones it is given. Delivered runs `markOrderFulfillmentAsDeliveredWorkflow` once, whose `delivery.created` captures a cash order's payment (ADR 0141's subscriber). Returned to origin sets the shipment's stage. Cancelled sets it only while the shipment has no standing fulfilment, since one that has records its own cancellation, made in Admin. A shipped or delivered label for a shipment with no standing fulfilment is refused, so it is logged.
- Delivered and Returned to origin move the order only once Shiprocket's tracking read for the AWB (`trackingStatus` in `modules/shiprocket/client.ts`) reports a label of the same family. A token that leaks can't mark a parcel delivered and take a cash payment that way. A 2xx the client can't read counts as Shiprocket being unavailable, so the scan is refused and logged, never read as "no scan yet" and never as a confirmation.
- The courier's time is Shiprocket's, written in IST without a zone: day first in the webhook, year first in its scans. It is read through the shared `fromISTParts`, and a missing or impossible date falls back to the time the scan arrived.
- The last status is written last (`recordTrackingStatusStep`), so a scan whose move failed is not remembered as done, and Shiprocket's repeat of it is tried again. An older scan arriving late still moves the fulfilment but never moves the last status back.
- `applyTrackingEventWorkflow` runs under the lock `courier:<awb>`, so two scans of one parcel never both ship it, and since ADR 0192 under the order's own parcel's lock, which Admin's Mark as shipped and Mark as delivered take too. Medusa's two workflows run as its steps: their own lock steps are skipped there, and their events wait until it finishes. An AWB the store never booked (a return booked in Shiprocket's panel, Shiprocket's own test) changes nothing and is logged at info, not as a failure. Since ADR 0207 the scan's order says whether it is the new AWB of a parcel that another courier took, which is then followed, and a scan of a parcel of the store's own that no shipment takes is told to the operator.

## What the operator and the shopper see

- Admin's Order operations gains a Courier status row, the label as the courier wrote it and when. The shopper's order page already shows it under the AWB, in sentence case with the day (lesson 126), until the parcel comes back (ADR 0206).
- The shipped email, "Your order 1042 is on its way", is sent once per fulfilment on Medusa's `shipment.created`, to the account that placed the order and greeting its first name, as the confirmation is (ADR 0139). It carries the tracking number, the pieces, when the parcel should arrive and where, the amount to keep ready for a cash-on-delivery parcel, and the order on the account's page with its invoice. The owner chose on 19 December 2026 that it follows DESIGN.md's order emails line: its one pill, "Track your parcel", ends the body. DESIGN.md's line names it. Its order link is the account's order page until the signed link (slice 68). A shipment or an order that asked for no notification sends none. No email goes on delivery (slice 73).

## Settings

- Shiprocket's settings are three, all or none: `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD` and `SHIPROCKET_WEBHOOK_TOKEN`, as Razorpay's key, secret and webhook secret are. The owner makes the token with `openssl rand -hex 32`. A placeholder in a third party's secret (`your_razorpay_secret`, `replace_me_with_the_token`) is refused at start. The tests and the browser tests' stack set made-up tokens.
- `setup-store` makes the return reason "Returned to origin" (`rto`), which the credit notes read (slice 67), and `--check` names it when it is missing.

## The old tests

- Brought whole: `modules/logistics/__tests__/tracking.unit.spec.ts` and the shared `courier-events.test.ts`. `integration-tests/http/courier.spec.ts` comes with the fake SES where the old read Mailpit, the log line where it read Sentry, an account per order, and the account's order view where the old read the order link's. Its two cases of the order link wait for slice 68.
- The waiting slice 66 cases run: Shiprocket's tracking read (3), the env check's placeholder, the shipped email (3) and setup-store's whole store. The setup-store case names the warehouse as this store does and expects Standard delivery's flat price (ADR 0141).

## Consequences

- An order moves to shipped and delivered with nobody pressing anything, and the shopper hears when it leaves.
- A forged Delivered needs Shiprocket's own tracking to agree, so the token alone can't take a cash payment.
- The in-memory locking module holds `courier:<awb>` within one backend process; production needs Redis's locking provider (round 4), as ADR 0141 says.
- A failed scan is a log line until Sentry (lesson 136); returned to origin leaves the money to the credit notes (lesson 129).
- The first real parcel, after ordering opens, confirms the labels' words, the timestamp's form and the tracking read's answer, which this store knows from Shiprocket's published API collection and the old store.
