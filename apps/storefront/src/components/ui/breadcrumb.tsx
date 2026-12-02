import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import Link from "next/link"
import type { UrlObject } from "node:url"
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

// shadcn's Breadcrumb, rewired to DESIGN.md's Breadcrumbs. Its parts hold no behaviour, so they are
// a list of links, as the old store's are.
// - A navigation landmark named Breadcrumb, in small dust type.
// - From 768 px an ordered list. Each parent is a Next.js link 44 px tall, dust, with a kajal
//   underline under the pointer and at the keyboard's focus. A 16 px dust chevron follows it
//   inside its own item, hidden from a screen reader, so a wrapped line never starts with one.
//   The page shown is kajal at 700, marked aria-current, and not a link.
// - Below 768 px the list gives way to one link to the parent: a 16 px kajal chevron and the
//   parent's name. A screen reader hears "Back to" before the name. The ellipsis of shadcn's part
//   goes: no trail of the store is deep enough to fold.
type LinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: UrlObject }

const link =
  "inline-flex min-h-11 items-center text-dust no-underline decoration-kajal hover:underline focus-visible:underline"

function Breadcrumb({ className, ...props }: ComponentProps<"nav">) {
  return (
    <nav
      aria-label="Breadcrumb"
      data-slot="breadcrumb"
      className={cn("text-small text-dust", className)}
      {...props}
    />
  )
}

function BreadcrumbList({ className, ...props }: ComponentProps<"ol">) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn("hidden flex-wrap items-center md:flex", className)}
      {...props}
    />
  )
}

function BreadcrumbItem({ className, ...props }: ComponentProps<"li">) {
  return (
    <li data-slot="breadcrumb-item" className={cn("flex items-center", className)} {...props} />
  )
}

function BreadcrumbLink({ className, ...props }: LinkProps) {
  return <Link data-slot="breadcrumb-link" className={cn(link, className)} {...props} />
}

function BreadcrumbPage({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-page"
      aria-current="page"
      className={cn("inline-flex min-h-11 items-center font-bold text-kajal", className)}
      {...props}
    />
  )
}

function BreadcrumbSeparator({ className }: { className?: string }) {
  return (
    <ChevronRightIcon
      size={16}
      data-slot="breadcrumb-separator"
      className={cn("mx-1 size-4 shrink-0", className)}
      focusable="false"
    />
  )
}

/** The phone's one link to the parent: a chevron and "All pieces", read out as "Back to All pieces". */
function BreadcrumbBack({ className, children, ...props }: LinkProps) {
  return (
    <Link
      data-slot="breadcrumb-back"
      className={cn(link, "gap-1 font-medium md:hidden", className)}
      {...props}
    >
      <ChevronLeftIcon size={16} className="size-4 shrink-0 text-kajal" focusable="false" />
      <span>
        <span className="sr-only">Back to </span>
        {children}
      </span>
    </Link>
  )
}

export {
  Breadcrumb,
  BreadcrumbBack,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
}
