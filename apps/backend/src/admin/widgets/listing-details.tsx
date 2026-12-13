import type { ProductDetailsBodyInput, ProductDetailsDTO } from "@artisankatha/shared"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { DetailWidgetProps, HttpTypes } from "@medusajs/framework/types"
import { Button, Container, Drawer, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useRef, useState } from "react"

import { DetailsForm } from "../components/listing-details/details-form"
import { FactsSummary } from "../components/listing-details/facts-summary"
import { ReadinessPanel, ReadinessPlaceholder } from "../components/listing-details/readiness-panel"
import { bodyOf, formOf, summaryOf } from "../lib/listing-form"
import { useAdminMutation } from "../lib/mutation"
import { sdk } from "../lib/sdk"

// The Listing details widget on Admin's product page (ADR 0113): the piece's readiness, the saved
// facts, and an Edit button that opens the facts form in a drawer. It reads and saves through the
// one route, GET and POST /admin/products/:id/details, whose every answer carries the readiness
// (ADR 0114), built from Medusa's own UI components as they are.

const ListingDetailsWidget = ({ data: product }: DetailWidgetProps<HttpTypes.AdminProduct>) => {
  const [editing, setEditing] = useState(false)
  const changed = useRef(false)
  const onChanged = useCallback((now: boolean) => {
    changed.current = now
  }, [])
  const prompt = usePrompt()
  const queryClient = useQueryClient()
  const path = `/admin/products/${product.id}/details`

  // The key carries the product's updated_at, so an edit in Medusa's own sections of the page, such
  // as a variant added, reads the facts and the variants again. The rows keep the facts they show
  // until the new answer comes.
  const queryKey = ["listing-details", product.id, product.updated_at]
  const { data, isLoading, isError, isPlaceholderData } = useQuery({
    queryKey,
    queryFn: () => sdk.client.fetch<ProductDetailsDTO>(path),
    placeholderData: keepPreviousData,
  })

  const save = useAdminMutation({
    mutationFn: (body: ProductDetailsBodyInput) =>
      sdk.client.fetch<ProductDetailsDTO>(path, { method: "POST", body }),
    onSuccess: (saved) => {
      // The save answers the facts as the route now holds them, so the widget shows that answer
      // without reading it again. Medusa's own Variants section reads its list again, since it
      // shows a SKU the save may have written. "product_variants" is the dashboard's own key for
      // that list in Medusa 2.23.1, and the browser journey checks that the SKU shows there.
      queryClient.setQueryData(queryKey, saved)
      void queryClient.invalidateQueries({ queryKey: ["product_variants"] })
      setEditing(false)
      toast.success("Listing details saved")
    },
    onError: (error) => toast.error(error.message),
  })

  // Esc, the close button, Cancel and a press outside the drawer all close it. A form that holds
  // changes asks first, in the words of Admin's own drawers. The question waits for the next task:
  // asked inside the Escape key's own handling, the same key press closed it at once.
  const close = async () => {
    if (save.isPending) return
    if (changed.current) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      const leave = await prompt({
        title: "Are you sure you want to leave this form?",
        description: "You have unsaved changes that will be lost if you exit this form.",
        confirmText: "Continue",
        cancelText: "Cancel",
      })
      if (!leave) return
    }
    setEditing(false)
  }

  return (
    <Container role="region" aria-labelledby="listing-details-heading" className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Heading level="h2" id="listing-details-heading">
          Listing details
        </Heading>
        <Button
          size="small"
          variant="secondary"
          disabled={!data || isPlaceholderData}
          onClick={() => setEditing(true)}
        >
          Edit
        </Button>
      </div>
      {isError ? (
        <div className="px-6 py-4">
          <Text size="small" leading="compact" className="text-ui-fg-error">
            The listing details didn't load. Reload the page to try again.
          </Text>
        </div>
      ) : (
        <>
          {data ? (
            <ReadinessPanel readiness={data.readiness} variants={data.variants} />
          ) : (
            <ReadinessPlaceholder />
          )}
          <FactsSummary
            rows={summaryOf(data?.details ?? null, data?.images ?? [])}
            loading={isLoading}
          />
        </>
      )}
      {data ? (
        <Drawer open={editing} onOpenChange={(open) => (open ? setEditing(true) : void close())}>
          <Drawer.Content>
            <DetailsForm
              initial={formOf(data)}
              images={data.images}
              variants={data.variants}
              suggestions={data.readiness.sku_suggestions}
              saving={save.isPending}
              onSave={(form) => save.mutate(bodyOf(form, data.variants))}
              onChanged={onChanged}
            />
          </Drawer.Content>
        </Drawer>
      ) : null}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details" })

export default ListingDetailsWidget
