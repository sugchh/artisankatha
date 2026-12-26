import {
  formatINR,
  type OrderOperationsDTO,
  type ParcelReturnDTO,
  type RefundDismissedDTO,
  type RefundSentAgainDTO,
  type ShipmentBodyInput,
} from "@artisankatha/shared"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { DetailWidgetProps, HttpTypes } from "@medusajs/framework/types"
import { Spinner } from "@medusajs/icons"
import { Button, Container, Heading, Text, toast } from "@medusajs/ui"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { OperationsSummary } from "../components/order-operations/operations-summary"
import { ShipmentDialog } from "../components/order-operations/shipment-dialog"
import { focusOn } from "../lib/leave"
import { useAdminMutation } from "../lib/mutation"
import { orderStateOf, receiveReturnPath } from "../lib/order-operations"
import { sdk } from "../lib/sdk"

// The Order operations widget on Admin's order page (ADR 0141): the payment and its refunds, the
// delivery promise, the phone confirmation, the invoice and its download, the shipment's stage
// while its steps are unfinished, then the fulfilment's AWB, label and dates, and Create shipment
// or Resume shipment, whose dialog carries the parcel, the e-way bill number and, for cash on
// delivery, "Confirmed by phone". It reads and presses through the one route, GET and POST
// /admin/orders/:id/shipments, and sends only its own fields. While a parcel that the courier brought
// back isn't received, its button is Receive the parcel (ADR 0192): POST /admin/orders/:id/parcel-return
// opens Medusa's return for it, and the page goes on to Medusa's own Receive items. A refund that Razorpay
// took and then failed has Send it again (ADR 0199), POST /admin/orders/:id/refunds/:refund_id/send-again,
// and each refund that waits for the operator has Dismiss (ADR 0200), /dismiss in its place. Built from
// Medusa's own UI components as they are (ADR 0113), usable at 390 px. A press the route refuses shows
// the refusal and reads the order again, so the step that stopped is shown. What a cancelled order has still
// to refund goes without a press, so the widget reads that again each minute.

const operationsKey = (orderId: string) => ["order-operations", orderId]
/** How often the widget reads an order again that has money still to refund, which the store's job sends. */
const READ_AGAIN_MS = 60_000
/** The button that opens the dialog. The focus goes back to it when the dialog closes. */
const DIALOG_BUTTON = "order-operations-button"
/** The widget's heading, which takes the focus instead once a press leaves nothing to press. */
const HEADING = "order-operations-heading"

const OrderOperationsWidget = ({ data: order }: DetailWidgetProps<HttpTypes.AdminOrder>) => {
  const [dialogOpen, setDialogOpen] = useState(false)
  // Where the focus goes when the dialog closes: the button, unless the answer to a press has no
  // action, when the button is about to go and the heading takes it.
  const afterDialog = useRef(DIALOG_BUTTON)
  const queryClient = useQueryClient()
  const path = `/admin/orders/${order.id}/shipments`

  // The widget shows its last answer until the new one lands.
  const { data, isLoading, isError, isPlaceholderData } = useQuery({
    queryKey: [...operationsKey(order.id), orderStateOf(order)],
    queryFn: () => sdk.client.fetch<OrderOperationsDTO>(path),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.still_to_refund ? READ_AGAIN_MS : false),
  })

  // The dashboard's own order queries. "orders" is its key for them in Medusa 2.23.1.
  const refreshPage = () =>
    void queryClient.invalidateQueries({ queryKey: ["orders", "detail", order.id] })
  const refresh = () => {
    // The widget, and the page, whose fulfilment section shows the fulfilment a press created.
    void queryClient.invalidateQueries({ queryKey: operationsKey(order.id) })
    refreshPage()
  }

  // Once the job has sent what was still to refund, the page's Payments has that refund too.
  const owes = data?.still_to_refund !== undefined
  const owed = useRef(owes)
  useEffect(() => {
    if (owed.current && !owes) refreshPage()
    owed.current = owes
  }, [owes])

  const ship = useAdminMutation({
    mutationFn: (body: ShipmentBodyInput) =>
      sdk.client.fetch<OrderOperationsDTO>(path, { method: "POST", body }),
    onSuccess: (answer) => {
      refresh()
      if (!answer.action) afterDialog.current = HEADING
      setDialogOpen(false)
      toast.success(
        answer.fulfilment
          ? "Shipment created: the label is ready"
          : answer.ewaybill_required && !answer.shipment?.ewaybill_no
            ? "Invoice issued: enter the e-way bill number to book the courier"
            : "Shipment saved"
      )
    },
    onError: (error) => {
      refresh()
      setDialogOpen(false)
      toast.error(error.message)
    },
  })

  const receive = useAdminMutation({
    mutationFn: () =>
      sdk.client.fetch<ParcelReturnDTO>(`/admin/orders/${order.id}/parcel-return`, {
        method: "POST",
      }),
    onSuccess: ({ return_id }) =>
      window.location.assign(receiveReturnPath(window.location.pathname, order.id, return_id)),
    onError: (error) => {
      refresh()
      toast.error(error.message)
    },
  })

  /** A press's route on one of the refunds that wait for the operator. */
  const onRefund = (refundId: string, press: "send-again" | "dismiss") =>
    `/admin/orders/${order.id}/refunds/${refundId}/${press}`
  const refundPressed = (words: string) => {
    refresh()
    // The button goes with what it was for.
    document.getElementById(HEADING)?.focus()
    toast.success(words)
  }
  const refundRefused = (error: Error) => {
    refresh()
    toast.error(error.message)
  }

  const sendAgain = useAdminMutation({
    mutationFn: (refundId: string) =>
      sdk.client.fetch<RefundSentAgainDTO>(onRefund(refundId, "send-again"), { method: "POST" }),
    onSuccess: ({ amount_paise }) =>
      refundPressed(`Refund of ${formatINR(amount_paise)} sent again`),
    onError: refundRefused,
  })

  const dismiss = useAdminMutation({
    mutationFn: (refundId: string) =>
      sdk.client.fetch<RefundDismissedDTO>(onRefund(refundId, "dismiss"), { method: "POST" }),
    onSuccess: () => refundPressed("Dismissed: Sentry tells you no more of that refund"),
    onError: refundRefused,
  })
  const waits = isPlaceholderData || sendAgain.isPending || dismiss.isPending

  const action = data?.action ?? null
  return (
    <Container role="region" aria-labelledby={HEADING} className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Heading level="h2" id={HEADING} tabIndex={-1}>
          Order operations
        </Heading>
        {action ? (
          <Button
            id={DIALOG_BUTTON}
            size="small"
            variant="secondary"
            disabled={ship.isPending || isPlaceholderData}
            onClick={() => {
              afterDialog.current = DIALOG_BUTTON
              setDialogOpen(true)
            }}
          >
            {action === "resume" ? "Resume shipment" : "Create shipment"}
          </Button>
        ) : data?.came_back ? (
          <Button
            size="small"
            variant="secondary"
            isLoading={receive.isPending || receive.isSuccess}
            disabled={isPlaceholderData}
            onClick={() => receive.mutate()}
          >
            Receive the parcel
          </Button>
        ) : null}
      </div>
      {isLoading ? (
        <div role="status" className="flex justify-center px-6 py-4">
          <Spinner className="animate-spin text-ui-fg-subtle" aria-hidden />
          <span className="sr-only">Loading order operations</span>
        </div>
      ) : isError || !data ? (
        <div className="px-6 py-4">
          <Text size="small" leading="compact" className="text-ui-fg-error">
            The order's operations could not be read. Reload the page to try again.
          </Text>
        </div>
      ) : (
        <>
          <OperationsSummary
            orderId={order.id}
            dto={data}
            sendAgain={{
              press: sendAgain.mutate,
              pressed: sendAgain.isPending ? sendAgain.variables : null,
              disabled: waits,
            }}
            dismiss={{
              press: dismiss.mutate,
              pressed: dismiss.isPending ? dismiss.variables : null,
              disabled: waits,
            }}
          />
          {dialogOpen ? (
            <ShipmentDialog
              dto={data}
              saving={ship.isPending}
              onSubmit={(body) => ship.mutate(body)}
              onClose={() => setDialogOpen(false)}
              onCloseAutoFocus={(event) => {
                focusOn(afterDialog.current)(event)
                // The button waits while a press is sent, and a waiting button takes no focus.
                if (document.activeElement?.id !== afterDialog.current) {
                  document.getElementById(HEADING)?.focus()
                }
              }}
            />
          ) : null}
        </>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details" })

export default OrderOperationsWidget
