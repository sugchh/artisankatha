import {
  formatFullDate,
  istDate,
  type OrderOperationsDTO,
  type ShipmentBodyInput,
} from "@artisankatha/shared"
import { Button, Checkbox, FocusModal, Heading, Hint, Input, Label, Text } from "@medusajs/ui"
import { useState, type FormEvent } from "react"

import { focusOn, useAskToLeave } from "../../lib/leave"
import {
  EWAY_BILL_THRESHOLD,
  PARCEL_FIELDS,
  PARCEL_LABELS,
  SHIPMENT_FIELDS,
  shipmentBodyOf,
  shipmentFieldId,
  shipmentFormChanged,
  shipmentFormOf,
  type ShipmentField,
  type ShipmentForm,
  type ShipmentProblems,
} from "../../lib/order-operations"
import { Field } from "../field"

// The Create shipment dialog in Medusa's FocusModal (ADR 0141): the parcel as packed, summed from
// the variants and editable; the e-way bill number when the consignment is worth the threshold or
// more, made from the invoice the first press issues; and, for a cash-on-delivery order not
// confirmed yet, the required "Confirmed by phone". Resume shipment opens the same dialog. It is
// laid out as Medusa's own create modals are, its title and the order's number at the top of the
// form's column, and it opens with the focus on its title, so a phone's keyboard doesn't cover the
// tick and the button while the summed parcel usually stands. Before a press it says under each
// field what to fix and puts the focus on the first, as Admin's other forms do. Closing a dialog
// that holds changes asks first, in the words of Admin's own drawers (ADR 0113). Once a press is sent, Cancel still closes the dialog at once: the press lands all the
// same, and the widget shows what it did.

const COD_CONFIRMED = shipmentFieldId("cod_confirmed")
const TITLE = "shipment-dialog-title"
const DESCRIPTION = "shipment-dialog-description"

export function ShipmentDialog({
  dto,
  saving,
  onSubmit,
  onClose,
  onCloseAutoFocus,
}: {
  dto: OrderOperationsDTO
  saving: boolean
  onSubmit: (body: ShipmentBodyInput) => void
  onClose: () => void
  /** Puts the focus back on the widget once the dialog has closed. */
  onCloseAutoFocus: (event: Event) => void
}) {
  const [form, setForm] = useState<ShipmentForm>(() => shipmentFormOf(dto))
  const [problems, setProblems] = useState<ShipmentProblems>({})
  const title = dto.action === "resume" ? "Resume shipment" : "Create shipment"

  const askToLeave = useAskToLeave()
  const close = async () => {
    if (saving || (await askToLeave(shipmentFormChanged(form, dto)))) onClose()
  }
  /** Changes the form, and drops the problem of the field that changed. */
  const change = (field: ShipmentField, next: ShipmentForm) => {
    setForm(next)
    setProblems(({ [field]: _fixed, ...rest }) => rest)
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const result = shipmentBodyOf(form, dto)
    if (result.ok) return onSubmit(result.body)
    setProblems(result.problems)
    const first = SHIPMENT_FIELDS.find((field) => result.problems[field])
    if (first) document.getElementById(shipmentFieldId(first))?.focus()
  }

  const codError = problems.cod_confirmed
  return (
    <FocusModal open onOpenChange={(open) => !open && void close()}>
      {/* The heading's own id replaces the one Radix gives its title, so the dialog names its
          title and its description by id itself. */}
      <FocusModal.Content
        aria-labelledby={TITLE}
        aria-describedby={DESCRIPTION}
        onOpenAutoFocus={focusOn(TITLE)}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form noValidate onSubmit={submit} className="flex h-full flex-col overflow-hidden">
          <FocusModal.Header />
          <FocusModal.Body className="flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-lg flex-col gap-y-8 px-6 py-8">
              <div>
                <FocusModal.Title asChild>
                  <Heading id={TITLE} tabIndex={-1}>
                    {title}
                  </Heading>
                </FocusModal.Title>
                <FocusModal.Description asChild>
                  <Text id={DESCRIPTION} size="small" className="text-ui-fg-subtle">
                    Order #{dto.display_id}
                  </Text>
                </FocusModal.Description>
              </div>
              <fieldset className="flex flex-col gap-y-4">
                <legend>
                  <Text size="small" leading="compact" weight="plus">
                    Parcel as packed
                  </Text>
                </legend>
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  Summed from the pieces' measures; change it to what you packed.
                </Text>
                <div className="grid grid-cols-2 gap-4">
                  {PARCEL_FIELDS.map((field) => (
                    <Field
                      key={field}
                      id={shipmentFieldId(field)}
                      label={PARCEL_LABELS[field]}
                      error={problems[field]}
                    >
                      {(aria) => (
                        <Input
                          id={shipmentFieldId(field)}
                          size="small"
                          inputMode="numeric"
                          value={form.parcel[field]}
                          onChange={(event) =>
                            change(field, {
                              ...form,
                              parcel: { ...form.parcel, [field]: event.target.value },
                            })
                          }
                          {...aria}
                        />
                      )}
                    </Field>
                  ))}
                </div>
              </fieldset>

              {dto.ewaybill_required ? (
                <Field
                  id={shipmentFieldId("ewaybill_no")}
                  label="E-way bill number"
                  hint={
                    dto.invoice
                      ? `The consignment is ${EWAY_BILL_THRESHOLD} or more. Generate the e-way bill from invoice ${dto.invoice.number} dated ${formatFullDate(istDate(new Date(dto.invoice.issued_at)))}, then enter its 12-digit number.`
                      : `The consignment is ${EWAY_BILL_THRESHOLD} or more. The invoice is issued first; then generate the e-way bill from it and enter its 12-digit number here.`
                  }
                  error={problems.ewaybill_no}
                >
                  {(aria) => (
                    <Input
                      id={shipmentFieldId("ewaybill_no")}
                      size="small"
                      inputMode="numeric"
                      value={form.ewaybill_no}
                      onChange={(event) =>
                        change("ewaybill_no", { ...form, ewaybill_no: event.target.value })
                      }
                      {...aria}
                    />
                  )}
                </Field>
              ) : null}

              {dto.cod_confirmation_required ? (
                <div className="flex items-start gap-x-2">
                  <Checkbox
                    id={COD_CONFIRMED}
                    aria-describedby={`${COD_CONFIRMED}-hint${codError ? ` ${COD_CONFIRMED}-error` : ""}`}
                    aria-invalid={codError !== undefined}
                    checked={form.cod_confirmed}
                    onCheckedChange={(checked) =>
                      change("cod_confirmed", { ...form, cod_confirmed: checked === true })
                    }
                  />
                  <div className="flex flex-col gap-y-1">
                    <Label htmlFor={COD_CONFIRMED} size="small">
                      Confirmed by phone
                    </Label>
                    <Text
                      id={`${COD_CONFIRMED}-hint`}
                      size="small"
                      leading="compact"
                      className="text-ui-fg-subtle"
                    >
                      Cash on delivery ships only once the buyer has confirmed the order by phone or
                      WhatsApp.
                    </Text>
                    {codError ? (
                      <Hint id={`${COD_CONFIRMED}-error`} variant="error">
                        {codError}
                      </Hint>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </FocusModal.Body>
          <FocusModal.Footer>
            <div className="flex items-center justify-end gap-x-2">
              <FocusModal.Close asChild>
                <Button type="button" size="small" variant="secondary">
                  Cancel
                </Button>
              </FocusModal.Close>
              <Button type="submit" size="small" isLoading={saving}>
                {title}
              </Button>
            </div>
          </FocusModal.Footer>
        </form>
      </FocusModal.Content>
    </FocusModal>
  )
}
