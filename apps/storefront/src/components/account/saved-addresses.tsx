import { addressLines, normalizeIndianMobile } from "@artisankatha/shared"
import { CheckIcon, PlusIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { Suspense } from "react"

import { AccountShell } from "@/components/account/account-shell"
import { EmptyState } from "@/components/feedback/empty-state"
import { buttonVariants } from "@/components/ui/button-variants"
import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"
import { deleteAddress, makeDefaultAddress } from "@/lib/actions/addresses"
import { addressPlace, deleteLabel, type SavedAddress } from "@/lib/addresses"
import { readAccount, readForAccount } from "@/lib/data/account"
import { card } from "@/lib/layout"

// The Addresses page (ADR 0136): "Addresses" and what checkout does with them in the static shell,
// with "Add an address" at the heading's right. Then, at request time, the account's saved
// addresses as cards, the default first and marked, each with Edit, Make default (the default has
// none) and a Delete whose name says the address. Delete asks first: the bin is a native
// disclosure that opens "Delete this address?" with its button, and needs no script. Make default
// and Delete are plain forms that post, so they work before any script runs. Under the
// cards, that a past order keeps the address it went to. A visitor who isn't signed in, or whose
// session the backend no longer takes, goes to Sign in and comes back here.

const ADDRESSES = "/account/addresses"

export function SavedAddressesPage() {
  return (
    <AccountShell current="addresses">
      <div className="flex flex-col gap-8 xl:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="text-h1 text-kajal">Addresses</h1>
            <p className="max-w-measure text-body text-dust">
              Checkout offers these first, with the default chosen for you.
            </p>
          </div>
          <Link
            href={`${ADDRESSES}/new`}
            className={`${buttonVariants({ variant: "outline" })} max-w-full`}
          >
            <PlusIcon size={20} aria-hidden="true" focusable="false" />
            Add an address
          </Link>
        </div>
        <Suspense fallback={<AddressesSkeleton />}>
          <SavedAddresses />
        </Suspense>
      </div>
    </AccountShell>
  )
}

/** The request-time list: exported for the component test, which calls it as the server does. */
export async function SavedAddresses() {
  const { addresses } = await readForAccount(ADDRESSES, readAccount)
  if (addresses.length === 0) {
    return (
      // "Add an address" stands in the heading's row above, the page's one action.
      <EmptyState
        heading="No addresses yet"
        sentence="Add the address you send parcels to."
        action={null}
      />
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <ul className="grid gap-4 md:grid-cols-2">
        {addresses.map((address) => (
          <AddressCard key={address.id} address={address} />
        ))}
      </ul>
      <p className="max-w-measure text-small text-dust">
        If you change or delete an address, your past orders keep the address they went to.
      </p>
    </div>
  )
}

function AddressCard({ address }: { address: SavedAddress }) {
  const { fields } = address
  const [name, ...rest] = addressLines({
    ...fields,
    landmark: fields.landmark || null,
    phone: normalizeIndianMobile(fields.phone) ?? fields.phone,
  })
  // An address made in Admin may leave a line empty.
  const lines = rest.filter(Boolean)
  const place = addressPlace(address)
  return (
    <li className={`${card} flex flex-col gap-4`}>
      {address.isDefault ? (
        <span className="inline-flex min-h-7 items-center gap-1.5 self-start rounded-sm bg-khadi px-3 text-small font-medium text-kajal">
          <CheckIcon size={16} className="size-4" aria-hidden="true" focusable="false" />
          Default
        </span>
      ) : null}
      <p className="text-body break-words text-kajal">
        <span className="font-bold">{name}</span>
        {lines.map((line, index) => (
          <span key={index} className="block">
            {line}
          </span>
        ))}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <Link href={`${ADDRESSES}/${address.id}`} className={buttonVariants({ variant: "ringed" })}>
          Edit<span className="sr-only"> the address at {place}</span>
        </Link>
        {address.isDefault ? null : (
          <form action={makeDefaultAddress}>
            <input type="hidden" name="address_id" value={address.id} />
            <button type="submit" className={buttonVariants({ variant: "link" })}>
              Make default<span className="sr-only"> the address at {place}</span>
            </button>
          </form>
        )}
        {/* Deleting what the account keeps is confirmed (WCAG 3.3.4): the bin opens the question,
            and pressed again it keeps the address. The marker is hidden, so the bin keeps its
            wash while the question is open. */}
        <details className="group ml-auto text-right open:basis-full">
          <summary
            aria-label={deleteLabel(address)}
            className={`${buttonVariants({ variant: "plain", size: "icon" })} cursor-pointer list-none group-open:bg-khadi [&::-webkit-details-marker]:hidden`}
          >
            <Trash2Icon size={20} aria-hidden="true" focusable="false" />
          </summary>
          <div className="mt-2 flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <p className="text-body text-kajal">Delete this address?</p>
            <form action={deleteAddress}>
              <input type="hidden" name="address_id" value={address.id} />
              <button type="submit" className={buttonVariants({ variant: "outline" })}>
                Yes, delete<span className="sr-only"> the address at {place}</span>
              </button>
            </form>
          </div>
        </details>
      </div>
    </li>
  )
}

/**
 * Two cards at the height of an address of six lines, the first with the Default tag over it, and
 * the line about past orders under them (DESIGN.md, Skeletons). From 768 px the two stand side by
 * side at the taller one's height, as cards in a row do.
 */
function AddressesSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only">Loading your addresses</span>
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-74 w-full rounded-md" />
        <Skeleton className="h-63 w-full rounded-md md:h-74" />
      </div>
      <div className="max-w-measure">
        <SkeletonLine text="text-small" width="w-full" />
        <SkeletonLine text="text-small" width="w-40" className="md:hidden" />
      </div>
    </div>
  )
}
