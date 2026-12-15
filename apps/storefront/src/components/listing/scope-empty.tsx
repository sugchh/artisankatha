import Link from "next/link"

import { EmptyState } from "@/components/feedback/empty-state"
import { buttonVariants } from "@/components/ui/button-variants"

/** Where an empty list sends the shopper. */
export type WayOn = Readonly<{ label: string; path: string }>

/**
 * A listing with no piece for sale, or the crafts index with no craft to list: the day its last
 * piece sells, until the next batch arrives. One sentence, and one way on.
 */
export function ScopeEmpty({ wayOn, as }: { wayOn: WayOn; as?: "h2" | "h3" }) {
  return (
    <EmptyState
      as={as}
      heading="No pieces here right now"
      sentence="The pieces here have found homes, or the next batch hasn't arrived yet."
      action={
        <Link href={{ pathname: wayOn.path }} className={buttonVariants({ variant: "outline" })}>
          {wayOn.label}
        </Link>
      }
    />
  )
}
