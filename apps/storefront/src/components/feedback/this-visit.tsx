"use client"

import type { ReactNode } from "react"

import { useAnswerOfThisVisit } from "@/lib/action-state"

/**
 * What a page drawn on the server says of the press that brought the shopper to it, such as Sign in's
 * refusal: said on that visit alone. Next keeps the page once it was left, and shows it again without it,
 * also when the store has drawn it again meanwhile, from the same address.
 */
export function ThisVisit({
  of,
  children,
}: Readonly<{
  /** The key of what is said, the same each time that the store draws the page. */
  of: string
  children: ReactNode
}>) {
  return useAnswerOfThisVisit(of) === null ? null : children
}
