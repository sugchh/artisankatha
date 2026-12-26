import {
  PAYMENT_METHOD_NAMES,
  formatDay,
  formatDayRange,
  formatINR,
  type OrderOperationsDTO,
  type Paise,
} from "@artisankatha/shared"
import { Button, Text } from "@medusajs/ui"
import type { ReactNode } from "react"

import {
  EWAY_BILL_THRESHOLD,
  STAGE_LABELS,
  cameBackLineOf,
  cancelledLineOf,
  creditNoteLineOf,
  documentHref,
  failedRefundLineOf,
  stillToRefundLineOf,
  unsentRefundLineOf,
  whenOf,
} from "../../lib/order-operations"

// What the Order operations widget shows of an order (ADR 0141), as Medusa's own sections list a
// record: how it was paid and refunded, the delivery promise, the phone confirmation, the invoice
// and its credit notes, oldest first, each with its download (ADR 0144), and the shipment: its
// stage and the step that failed while its steps are unfinished, then its Shiprocket order and the
// fulfilment's AWB, label, tracking link and dates, and the courier's last status (ADR 0143). Only
// what the order has is listed. A cancelled order says so first, in place of the promise, the phone
// confirmation and an e-way bill still needed: there is nothing to ship. Above that is what it has still to
// refund (ADR 0200), since Medusa's own message of a cancellation is green either way. A parcel that came
// back says first that its pieces are to be received (ADR 0192). Above the list too is each refund that waits
// for the operator, with a Dismiss that ends its daily report (ADR 0200): one that Razorpay failed, with its
// Send it again (ADR 0199), since Admin's own Refund is off once a payment was refunded in full, and one that
// never reached Razorpay.

type Row = Readonly<{ label: string; value: ReactNode }>

const LINK =
  "txt-compact-small text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover"

/** A link that opens in a tab of its own, and says so to a screen reader. */
function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

/**
 * A tax document's row: what it is, when it was issued, then its download from the document route.
 * The download's name ends with the document's number, so a screen reader's list of links tells an
 * order's several credit notes apart.
 */
function documentValue({
  number,
  lines,
  issuedAt,
  href,
  download,
}: Readonly<{
  number: string
  lines: readonly string[]
  issuedAt: string
  href: string
  download: string
}>) {
  return (
    <div className="flex flex-col items-start gap-y-1">
      {lines.map((line) => (
        <Text key={line} size="small" leading="compact">
          {line}
        </Text>
      ))}
      <Text size="small" leading="compact" className="text-ui-fg-subtle">
        Issued {whenOf(issuedAt)}
      </Text>
      <Link href={href}>
        {download}
        <span className="sr-only"> {number}</span>
      </Link>
    </div>
  )
}

function rowsOf(orderId: string, dto: OrderOperationsDTO): Row[] {
  const { payment, promise, invoice, shipment, fulfilment } = dto
  const toShip = dto.cancelled_at === null
  const rows: (Row | null)[] = [
    { label: "Payment", value: PAYMENT_METHOD_NAMES[payment.method] },
    payment.attempt_id ? { label: "Payment attempt", value: payment.attempt_id } : null,
    payment.razorpay_payment_id
      ? { label: "Razorpay payment", value: payment.razorpay_payment_id }
      : null,
    ...payment.refunds.map((refund) => ({
      label: "Refund",
      value: [
        formatINR(refund.amount_paise),
        refund.status,
        refund.utr_or_arn ? `UTR or ARN ${refund.utr_or_arn}` : null,
      ]
        .filter(Boolean)
        .join(", "),
    })),
    promise && toShip
      ? {
          label: "Delivery promise",
          value: `Dispatch by ${formatDay(promise.dispatch_by)}; delivery ${formatDayRange(promise.window_start, promise.window_end)}`,
        }
      : null,
    payment.method === "cod" && toShip
      ? {
          label: "Confirmed by phone",
          value: dto.cod_confirmed_at ? whenOf(dto.cod_confirmed_at) : "Not yet",
        }
      : null,
    invoice
      ? {
          label: "Invoice",
          value: documentValue({
            number: invoice.number,
            lines: [`${invoice.number}${invoice.status === "cancelled" ? ", cancelled" : ""}`],
            issuedAt: invoice.issued_at,
            href: documentHref(orderId, { kind: "invoice" }),
            download: "Download invoice",
          }),
        }
      : null,
    ...dto.credit_notes.map((note) => ({
      label: "Credit note",
      value: documentValue({
        number: note.number,
        lines: [note.number, creditNoteLineOf(note)],
        issuedAt: note.issued_at,
        href: documentHref(orderId, { kind: "credit_note", number: note.number }),
        download: "Download credit note",
      }),
    })),
    shipment && !fulfilment
      ? {
          label: "Shipment",
          value: `${STAGE_LABELS[shipment.stage]} (${shipment.reference})`,
        }
      : null,
    shipment && fulfilment ? { label: "Shiprocket order", value: shipment.reference } : null,
    shipment?.last_error
      ? {
          label: "Stopped at",
          value: (
            <Text size="small" leading="compact" className="text-ui-fg-error">
              {shipment.last_error}
            </Text>
          ),
        }
      : null,
    dto.ewaybill_required && !fulfilment && (toShip || shipment?.ewaybill_no)
      ? {
          label: "E-way bill",
          value:
            shipment?.ewaybill_no ?? `Needed: the consignment is ${EWAY_BILL_THRESHOLD} or more`,
        }
      : null,
    (fulfilment?.awb ?? shipment?.awb)
      ? { label: "AWB", value: fulfilment?.awb ?? shipment?.awb }
      : null,
    fulfilment?.label_url
      ? { label: "Label", value: <Link href={fulfilment.label_url}>Open label</Link> }
      : null,
    fulfilment?.tracking_url
      ? {
          label: "Tracking",
          value: <Link href={fulfilment.tracking_url}>Shiprocket tracking</Link>,
        }
      : null,
    fulfilment?.shipped_at ? { label: "Shipped", value: whenOf(fulfilment.shipped_at) } : null,
    fulfilment?.delivered_at
      ? { label: "Delivered", value: whenOf(fulfilment.delivered_at) }
      : null,
    shipment?.last_status
      ? {
          label: "Courier status",
          value: (
            <div className="flex flex-col items-start gap-y-1">
              <Text size="small" leading="compact">
                {shipment.last_status.label}
              </Text>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                {whenOf(shipment.last_status.at)}
              </Text>
            </div>
          ),
        }
      : null,
  ]
  return rows.filter((row): row is Row => row !== null)
}

/** A press on one of the refunds that wait: its button, which refund it is on now, and whether it has to wait. */
export type RefundPress = Readonly<{
  press: (refundId: string) => void
  pressed: string | null
  disabled: boolean
}>

/** A refund that waits for the operator: what of it is so, and the presses that it takes. */
function WaitingRefund({
  refund: { id, amount_paise },
  line,
  presses,
}: Readonly<{
  refund: Readonly<{ id: string; amount_paise: Paise }>
  line: string
  presses: readonly Readonly<{ label: string; on: RefundPress }>[]
}>) {
  return (
    <div className="flex flex-col items-start gap-y-3 px-6 py-4">
      <Text size="small" leading="compact">
        {line}
      </Text>
      <div className="flex flex-wrap items-center gap-2">
        {presses.map(({ label, on }) => (
          <Button
            key={label}
            size="small"
            variant="secondary"
            isLoading={on.pressed === id}
            disabled={on.disabled}
            onClick={() => on.press(id)}
          >
            {label}
            <span className="sr-only"> ({formatINR(amount_paise)})</span>
          </Button>
        ))}
      </div>
    </div>
  )
}

export function OperationsSummary({
  orderId,
  dto,
  sendAgain,
  dismiss,
}: Readonly<{
  orderId: string
  dto: OrderOperationsDTO
  sendAgain: RefundPress
  dismiss: RefundPress
}>) {
  const said = [
    dto.still_to_refund && stillToRefundLineOf(dto.still_to_refund),
    cancelledLineOf(dto) ?? cameBackLineOf(dto),
  ].filter((line) => line != null)
  const dismissing = { label: "Dismiss", on: dismiss }
  return (
    <>
      {said.map((line) => (
        <div key={line} className="px-6 py-4">
          <Text size="small" leading="compact">
            {line}
          </Text>
        </div>
      ))}
      {dto.failed_refunds?.map((refund) => (
        <WaitingRefund
          key={refund.id}
          refund={refund}
          line={failedRefundLineOf(refund)}
          presses={[
            { label: "Send it again", on: sendAgain },
            ...(refund.dismissed_at ? [] : [dismissing]),
          ]}
        />
      ))}
      {dto.unsent_refunds?.map((refund) => (
        <WaitingRefund
          key={refund.id}
          refund={refund}
          line={unsentRefundLineOf(refund)}
          presses={[dismissing]}
        />
      ))}
      <dl className="divide-y">
        {rowsOf(orderId, dto).map((row, index) => (
          <div
            key={`${row.label}-${index}`}
            className="grid grid-cols-2 items-start gap-x-4 px-6 py-3"
          >
            <dt>
              <Text size="small" leading="compact" weight="plus" className="text-ui-fg-subtle">
                {row.label}
              </Text>
            </dt>
            <dd className="min-w-0 break-words">
              {typeof row.value === "string" ? (
                <Text size="small" leading="compact">
                  {row.value}
                </Text>
              ) : (
                row.value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
  )
}
