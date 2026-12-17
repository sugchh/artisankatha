import { INDIAN_STATES } from "@artisankatha/shared"
import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { AccountShell } from "@/components/account/account-shell"
import { AddressForm } from "@/components/account/address-form"
import { flushLink } from "@/components/ui/button-variants"
import { Skeleton, SkeletonField, SkeletonLine } from "@/components/ui/skeleton"
import { EMPTY_ADDRESS_VALUES } from "@/lib/addresses"
import { readAccount, readForAccount } from "@/lib/data/account"
import { NO_BAG, readSavedPinAnswer } from "@/lib/data/saved-pin"
import { formEnd } from "@/lib/layout"

// Add an address, and an address's Edit (ADR 0136): "Addresses" back to the list and the heading
// in the static shell, then, at request time, the form, with the address's own values when it
// edits one. An id that names none of the account's addresses is not found, as another shopper's
// order is. Edit reads its saved PIN code's answer as the page renders, as the checkout does, so
// the form opens with it and asks nothing before the first paint. Where the box would change
// nothing the form says why instead: the account's first address becomes its default, and the
// default is the default already.

const ADDRESSES = "/account/addresses"
const HEADING = "address-heading"

const FIRST_IS_DEFAULT = "Your first address becomes your default, which checkout chooses for you."
const IS_DEFAULT = "This is your default address, which checkout chooses for you."

type Params = Promise<{ id: string }>

export function AddressFormPage({ params }: { params?: Params }) {
  return (
    <AccountShell current="addresses" within>
      <Link href={ADDRESSES} className={`${flushLink} xl:mt-6`}>
        <ArrowLeftIcon aria-hidden="true" focusable="false" />
        Addresses
      </Link>
      <h1 id={HEADING} className="mt-4 text-h1 text-kajal">
        {params ? "Edit the address" : "Add an address"}
      </h1>
      <div className="mt-8">
        <Suspense fallback={<FormSkeleton />}>
          <AddressFormSection params={params} />
        </Suspense>
      </div>
    </AccountShell>
  )
}

/** The request-time form: exported for the component test, which calls it as the server does. */
export async function AddressFormSection({ params }: { params?: Params }) {
  const id = params ? (await params).id : null
  const here = id ? `${ADDRESSES}/${id}` : `${ADDRESSES}/new`
  const { addresses } = await readForAccount(here, readAccount)
  const address = id ? addresses.find((saved) => saved.id === id) : null
  if (id && !address) notFound()
  const initialLookup = address
    ? await readSavedPinAnswer(address.fields.postal_code, NO_BAG, "address_pin_prefill_failed")
    : null
  return (
    <AddressForm
      labelledBy={HEADING}
      addressId={id}
      defaults={address?.fields ?? EMPTY_ADDRESS_VALUES}
      initialLookup={initialLookup}
      states={INDIAN_STATES}
      defaultNote={
        addresses.length === 0 ? FIRST_IS_DEFAULT : address?.isDefault ? IS_DEFAULT : null
      }
      cancelHref={ADDRESSES}
    />
  )
}

/**
 * The form to come, in its shape (DESIGN.md, Skeletons): the names side by side while each has
 * 9rem, the mobile number with its help, the PIN code's narrower box with its help over the city
 * and the state, the three lines of the street, the 44 px default box's row, and Save address with
 * Cancel, under it below 768 px and after it from there.
 */
function FormSkeleton() {
  return (
    <div aria-busy="true" className="flex max-w-measure flex-col">
      <span className="sr-only">Loading the address</span>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          <SkeletonField />
          <SkeletonField />
        </div>
        <SkeletonField>
          <SkeletonLine text="text-small" width="w-96 max-w-full" className="mt-2" />
        </SkeletonField>
        <div className="flex flex-wrap gap-x-3 gap-y-5 md:gap-x-4">
          <SkeletonField width="w-full max-w-40 md:max-w-45" className="basis-full">
            <SkeletonLine text="text-small" width="w-72 max-w-full" className="mt-2" />
          </SkeletonField>
          <SkeletonField className="min-w-0 grow basis-38" />
          <SkeletonField className="min-w-0 grow basis-38" />
        </div>
        <SkeletonField />
        <SkeletonField />
        <SkeletonField />
      </div>
      <SkeletonLine text="text-body" width="w-64 max-w-full" className="mt-6 h-11" />
      <div className={`mt-8 ${formEnd}`}>
        <Skeleton className="h-13 w-full rounded-pill md:w-40.5" />
        <SkeletonLine text="text-body" width="w-14" className="h-11" />
      </div>
    </div>
  )
}
