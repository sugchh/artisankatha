import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import Link from "next/link"
import type { UrlObject } from "node:url"
import type { ComponentProps, ReactNode } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { cn } from "@/lib/utils"

// shadcn's Pagination, as the old store rewired it to DESIGN.md. Its parts hold no behaviour, so
// they are links and lists. The old file comes whole but for its focus move after a page turn,
// which the store doesn't have yet.
// - A navigation landmark named Pagination, as one row.
// - "Previous" and "Next" are Next.js links drawn as outline pills, with a 16 px chevron. Below
//   768 px they read "Previous page" and "Next page". Without a page to go to, the pill is an
//   anchor with no address that says it is unavailable (aria-disabled), in a sutli edge with dust
//   words.
// - Page numbers are 44 px circles 8 px apart: links on cotton in a sutli edge, washed khadi on
//   hover. The current page is a kajal disc with cotton digits, marked aria-current and not linked.
// - A gap is an ellipsis in dust, which nothing can press.
const circle = "flex size-11 items-center justify-center rounded-pill border text-body"
const prevNext = `${buttonVariants({ variant: "outline" })} gap-1.5 px-4 [&_svg]:size-4`

type StepProps = {
  /** The page to go to; null on the first page for Previous and on the last for Next. */
  href: UrlObject | null
  className?: string
  /** The step's words beside its chevron; by default "Previous" or "Next", with " page" below 768 px. */
  children?: ReactNode
}

function PaginationStep({
  href,
  className,
  slot,
  children,
}: StepProps & { slot: string; children: ReactNode }) {
  if (href === null) {
    return (
      <a
        role="link"
        aria-disabled="true"
        data-slot={slot}
        className={cn(prevNext, "hover:bg-transparent", className)}
      >
        {children}
      </a>
    )
  }
  return (
    <Link href={href} data-slot={slot} className={cn(prevNext, className)}>
      {children}
    </Link>
  )
}

type LinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: UrlObject }

function Pagination({ className, ...props }: ComponentProps<"nav">) {
  return (
    <nav
      aria-label="Pagination"
      data-slot="pagination"
      className={cn("flex flex-wrap items-center gap-2", className)}
      {...props}
    />
  )
}

function PaginationContent({ className, ...props }: ComponentProps<"ol">) {
  return (
    <ol
      data-slot="pagination-content"
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  )
}

function PaginationItem(props: ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />
}

function PaginationLink({ className, ...props }: LinkProps) {
  return (
    <Link
      data-slot="pagination-link"
      className={cn(
        circle,
        "border-sutli bg-cotton font-medium text-kajal no-underline transition-[color,background-color,border-color] hover:bg-khadi",
        className
      )}
      {...props}
    />
  )
}

function PaginationCurrent({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="pagination-current"
      aria-current="page"
      className={cn(circle, "border-transparent bg-kajal font-bold text-cotton", className)}
      {...props}
    />
  )
}

function PaginationPrevious({
  children = (
    <>
      Previous<span className="md:hidden"> page</span>
    </>
  ),
  ...props
}: StepProps) {
  return (
    <PaginationStep slot="pagination-previous" {...props}>
      <ChevronLeftIcon size={16} aria-hidden="true" focusable="false" />
      {children}
    </PaginationStep>
  )
}

function PaginationNext({
  children = (
    <>
      Next<span className="md:hidden"> page</span>
    </>
  ),
  ...props
}: StepProps) {
  return (
    <PaginationStep slot="pagination-next" {...props}>
      {children}
      <ChevronRightIcon size={16} aria-hidden="true" focusable="false" />
    </PaginationStep>
  )
}

function PaginationEllipsis({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      data-slot="pagination-ellipsis"
      aria-hidden="true"
      className={cn("flex size-11 items-center justify-center text-body text-dust", className)}
      {...props}
    >
      …
    </li>
  )
}

export {
  Pagination,
  PaginationContent,
  PaginationCurrent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
}
