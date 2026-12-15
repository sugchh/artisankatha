import {
  VALUE_FIELDS,
  type NewValue,
  type ChangeListingValueInput,
  type ListingValueAnswer,
  type ListingValueDTO,
  type ListingValueDeleted,
  type ListingValuesDTO,
  type ValueField,
} from "@artisankatha/shared"
import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { AddValue } from "../../../components/listing-values/add-value"
import { RenameValue } from "../../../components/listing-values/rename-value"
import { ValueSection, type ValueAction } from "../../../components/listing-values/value-section"
import { capitalised } from "../../../lib/listing-form"
import { useAdminMutation } from "../../../lib/mutation"
import { sdk } from "../../../lib/sdk"

// Settings, Listing values (ADR 0122): the values of the store's own for a piece's stock nature,
// making method, materials and specs, beside Medusa's own Product Types and Tags. The operator adds
// one, changes its words, retires it or brings it back, and deletes one no piece has. The facts form
// on a product's page offers them beside the built-in ones.

const ROUTE = "/admin/listing-values"
const QUERY_KEY = ["listing-values"]

type Done = Readonly<{ done: string }>

/** What is open over the page: the form for a value to add, or for a value's new words. */
type Open = Readonly<{ adding: ValueField }> | Readonly<{ renaming: ListingValueDTO }> | null

const ListingValuesPage = () => {
  const [open, setOpen] = useState<Open>(null)
  const prompt = usePrompt()
  const queryClient = useQueryClient()
  const { data, isLoading, isError } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => sdk.client.fetch<ListingValuesDTO>(ROUTE),
  })
  const values = data?.values ?? []

  const after = {
    onSuccess: (_: unknown, { done }: Done) => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      setOpen(null)
      toast.success(done)
    },
    onError: (error: Error) => toast.error(error.message),
  }
  const add = useAdminMutation({
    mutationFn: ({ value }: Done & { value: NewValue }) =>
      sdk.client.fetch<ListingValueAnswer>(ROUTE, { method: "POST", body: value }),
    ...after,
  })
  const change = useAdminMutation({
    mutationFn: ({ key, change }: Done & { key: string; change: ChangeListingValueInput }) =>
      sdk.client.fetch<ListingValueAnswer>(`${ROUTE}/${key}`, { method: "POST", body: change }),
    ...after,
  })
  const remove = useAdminMutation({
    mutationFn: ({ key }: Done & { key: string }) =>
      sdk.client.fetch<ListingValueDeleted>(`${ROUTE}/${key}`, { method: "DELETE" }),
    ...after,
  })

  const act = async (value: ListingValueDTO, action: ValueAction) => {
    const { key } = value
    const words = capitalised(value.words)
    switch (action) {
      case "rename":
        return setOpen({ renaming: value })
      case "retire":
        return change.mutate({ key, change: { retired: true }, done: `${words} is retired` })
      case "bring back":
        return change.mutate({ key, change: { retired: false }, done: `${words} is back` })
      case "delete": {
        const sure = await prompt({
          title: `Delete ${words}?`,
          description: "No piece has it. You can't undo this.",
          confirmText: "Delete",
          cancelText: "Cancel",
        })
        if (sure) remove.mutate({ key, done: `${words} is deleted` })
      }
    }
  }

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="px-6 py-4">
        <Heading level="h1">Listing values</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Values of your own for a piece's listing details, beside the built-in ones. Retire one to
          take it off the form: the pieces that have it keep it.
        </Text>
        {isError ? (
          <Text size="small" leading="compact" className="text-ui-fg-error mt-2">
            The listing values didn't load. Reload the page to try again.
          </Text>
        ) : null}
      </Container>
      {isError
        ? null
        : VALUE_FIELDS.map((field) => (
            <ValueSection
              key={field}
              field={field}
              values={values.filter((value) => value.field === field)}
              loading={isLoading}
              busy={change.isPending || remove.isPending}
              onAdd={() => setOpen({ adding: field })}
              onAction={(value, action) => void act(value, action)}
            />
          ))}
      {open && "adding" in open ? (
        <AddValue
          field={open.adding}
          others={values}
          saving={add.isPending}
          onAdd={(value) => add.mutate({ value, done: `${capitalised(value.words)} is added` })}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open && "renaming" in open ? (
        <RenameValue
          value={open.renaming}
          all={values}
          saving={change.isPending}
          onRename={(words) =>
            change.mutate({ key: open.renaming.key, change: { words }, done: "Words saved" })
          }
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Listing values" })

export const handle = { breadcrumb: () => "Listing values" }

export default ListingValuesPage
