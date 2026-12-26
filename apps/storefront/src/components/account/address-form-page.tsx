import { STATE_CHOICES } from "@artisankatha/shared"
import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { AccountShell } from "@/components/account/account-shell"
import { AddressForm } from "@/components/account/address-form"
import { flushLink } from "@/components/ui/button-variants"
import { EMPTY_ADDRESS_VALUES } from "@/lib/addresses"
import { readAccount, readForAccount } from "@/lib/data/account"
import { NO_BAG, readSavedPinAnswer } from "@/lib/data/saved-pin"

// Add an address, and an address's Edit (ADR 0136): "Addresses" back to the list, the heading, and
// the form, with the address's own values when it edits one. An id that names none of the account's
// addresses is not found, as another shopper's order is. Edit reads its saved PIN code's answer as
// the page renders, as the checkout does, so the form opens with it and asks nothing before the
// first paint. Where the box would change nothing the form says why instead: the account's first
// address becomes its default, and the default is the default already.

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
        <AddressFormSection params={params} />
      </div>
    </AccountShell>
  )
}

/** The request-time form: exported for the component test, which calls it as the server does. */
export async function AddressFormSection({ params }: { params?: Params }) {
  const id = params ? (await params).id : null
  const here = id ? `${ADDRESSES}/${id}` : `${ADDRESSES}/new`
  const { addresses, shopper } = await readForAccount(here, async (session) => {
    const { addresses } = await readAccount(session)
    return { addresses, shopper: session.customerId }
  })
  const address = id ? addresses.find((saved) => saved.id === id) : null
  if (id && !address) notFound()
  const initialLookup = address
    ? await readSavedPinAnswer(address.fields.postal_code, NO_BAG, "address_pin_prefill_failed")
    : null
  return (
    <AddressForm
      // Next keeps the form of a page that was left, and what one shopper typed is never another's.
      key={shopper}
      labelledBy={HEADING}
      addressId={id}
      defaults={address?.fields ?? EMPTY_ADDRESS_VALUES}
      initialLookup={initialLookup}
      states={STATE_CHOICES}
      defaultNote={
        addresses.length === 0 ? FIRST_IS_DEFAULT : address?.isDefault ? IS_DEFAULT : null
      }
      cancelHref={ADDRESSES}
    />
  )
}
