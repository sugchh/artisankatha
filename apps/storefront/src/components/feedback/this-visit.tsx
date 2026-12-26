"use client"

import type { ReactNode } from "react"

import { useAnswerOfThisVisit } from "@/lib/action-state"

/**
 * What a page drawn on the server says of the press that brought the shopper to it, such as Sign in's
 * refusal: said on that visit alone. Next keeps the page once it was left, and shows it again without it.
 */
export function ThisVisit({ children }: Readonly<{ children: ReactNode }>) {
  return useAnswerOfThisVisit(children)
}
