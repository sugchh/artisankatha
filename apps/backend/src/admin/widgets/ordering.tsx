import {
  istDate,
  pauseNotice,
  type OrderingBodyOutput,
  type OrderingDTO,
} from "@artisankatha/shared"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, StatusBadge, Text, toast } from "@medusajs/ui"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { PauseOrdering } from "../components/pause-ordering"
import { useAdminMutation } from "../lib/mutation"
import { sdk } from "../lib/sdk"

// The Ordering panel on Admin's Store page, Settings › Store (ADR 0126): whether the store takes
// orders, what shoppers read while it doesn't, the form that pauses it, and the press that opens it
// again. Its zone asks for the page's top, but Medusa 2.23.1 draws every widget after the page's
// own sections, so it stands under Currencies, Locales and Metadata. It reads and saves through the one route, GET and POST /admin/ordering.

const ROUTE = "/admin/ordering"
const QUERY_KEY = ["ordering"]
/** The button that opens the form. The same one stays on the page as the state changes. */
const FORM_BUTTON = "ordering-form-button"

const OrderingWidget = () => {
  const [editing, setEditing] = useState(false)
  const queryClient = useQueryClient()
  const { data, isError } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => sdk.client.fetch<OrderingDTO>(ROUTE),
  })
  const save = useAdminMutation({
    mutationFn: (body: OrderingBodyOutput) =>
      sdk.client.fetch<OrderingDTO>(ROUTE, { method: "POST", body }),
    onSuccess: (saved) => {
      queryClient.setQueryData(QUERY_KEY, saved)
      // The page's own Metadata section counts the same switch. "store" is the dashboard's key for
      // the store's record in Medusa 2.23.1.
      void queryClient.invalidateQueries({ queryKey: ["store"] })
      setEditing(false)
      toast.success(saved.ordering.ordering_paused ? "Ordering is paused" : "Ordering is open")
    },
    onError: (error) => toast.error(error.message),
  })
  const ordering = data?.ordering
  const paused = ordering?.ordering_paused

  return (
    <Container role="region" aria-labelledby="ordering-heading" className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Heading level="h2" id="ordering-heading">
          Ordering
        </Heading>
        {ordering ? (
          <StatusBadge color={paused ? "orange" : "green"}>
            {paused ? "Paused" : "Open"}
          </StatusBadge>
        ) : null}
      </div>
      <div className="flex flex-col gap-y-4 px-6 py-4">
        {isError ? (
          <Text size="small" leading="compact" className="text-ui-fg-error">
            The ordering switch didn't load. Reload the page to try again.
          </Text>
        ) : (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            {ordering?.ordering_paused
              ? `Nobody can pay. Shoppers read: ${pauseNotice(ordering, istDate(new Date()))}`
              : "Shoppers can check out and pay."}
          </Text>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            id={FORM_BUTTON}
            size="small"
            variant="secondary"
            disabled={!ordering || save.isPending}
            onClick={() => setEditing(true)}
          >
            {paused ? "Change the day" : "Pause ordering"}
          </Button>
          {paused ? (
            <Button
              size="small"
              isLoading={save.isPending && !editing}
              onClick={() => save.mutate({ ordering_paused: false })}
            >
              Open ordering
            </Button>
          ) : null}
        </div>
      </div>
      {editing && ordering ? (
        <PauseOrdering
          paused={ordering.ordering_paused}
          until={ordering.paused_until}
          saving={save.isPending}
          onSave={(until) => save.mutate({ ordering_paused: true, paused_until: until })}
          onClose={() => setEditing(false)}
          openerId={FORM_BUTTON}
        />
      ) : null}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "store.details.before" })

export default OrderingWidget
