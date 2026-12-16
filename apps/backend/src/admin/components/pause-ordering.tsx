import { istDate, pauseNotice, type IsoDate } from "@artisankatha/shared"
import { Button, Drawer, Heading, Input, Text } from "@medusajs/ui"
import { useState, type FormEvent } from "react"

import { focusOn, useAskToLeave } from "../lib/leave"
import { dayProblem } from "../lib/ordering"
import { Field } from "./field"

// The form that pauses ordering, or changes the day of a pause, in Medusa's Drawer (ADR 0126). It
// asks for one thing, the day shoppers read that ordering reopens, and shows the sentence they will
// read. The day is the browser's own date field, so it can't be mistyped.

export function PauseOrdering({
  paused,
  until,
  saving,
  onSave,
  onClose,
  openerId,
}: {
  /** Whether ordering is paused already, so the form changes the pause's day. */
  paused: boolean
  until: IsoDate | null
  saving: boolean
  onSave: (until: IsoDate | null) => void
  onClose: () => void
  /** The button that opened the form, which takes the focus back. */
  openerId: string
}) {
  const before = until ?? ""
  const [day, setDay] = useState(before)
  const [problem, setProblem] = useState<string>()
  const today = istDate(new Date())

  const askToLeave = useAskToLeave()
  const close = async () => {
    if (!saving && (await askToLeave(day !== before))) onClose()
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const found = dayProblem(day, today)
    if (!found) return onSave(day || null)
    setProblem(found)
    document.getElementById("ordering-day")?.focus()
  }

  return (
    <Drawer open onOpenChange={(open) => !open && void close()}>
      <Drawer.Content
        onOpenAutoFocus={focusOn("ordering-day")}
        onCloseAutoFocus={focusOn(openerId)}
      >
        <form noValidate onSubmit={submit} className="flex flex-1 flex-col overflow-hidden">
          <Drawer.Header>
            <Drawer.Title asChild>
              <Heading>{paused ? "Change the day" : "Pause ordering"}</Heading>
            </Drawer.Title>
            <Drawer.Description>
              While ordering is paused shoppers still browse and fill a bag, but nobody can pay. An
              online payment that has already begun still makes its order.
            </Drawer.Description>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
            <Field
              id="ordering-day"
              label="Reopens on (optional)"
              hint="Shoppers read this day. Ordering stays paused until you open it here."
              error={problem}
            >
              {(aria) => (
                <Input
                  id="ordering-day"
                  type="date"
                  min={today}
                  value={day}
                  onChange={(event) => {
                    setDay(event.target.value)
                    setProblem(undefined)
                  }}
                  {...aria}
                />
              )}
            </Field>
            <Text size="small" role="status">
              Shoppers will read:{" "}
              {pauseNotice({ ordering_paused: true, paused_until: day || null }, today)}
            </Text>
          </Drawer.Body>
          <Drawer.Footer>
            <Drawer.Close asChild>
              <Button type="button" size="small" variant="secondary" disabled={saving}>
                Cancel
              </Button>
            </Drawer.Close>
            <Button type="submit" size="small" isLoading={saving}>
              {paused ? "Save" : "Pause ordering"}
            </Button>
          </Drawer.Footer>
        </form>
      </Drawer.Content>
    </Drawer>
  )
}
