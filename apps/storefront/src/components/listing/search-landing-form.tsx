"use client"

import Form from "next/form"
import { useEffect, type ComponentProps } from "react"

import { HEADER_SEARCH } from "@/lib/layout"

// The search page's own form, and what a reload did when a search landed (ADR 0155). next/form
// changes the page in place and leaves the header as it was: its field keeps the word and the
// focus. Only the search page loads this island, so no other page pays for it.

/** Empties the header's field once the page shows what it asked for, and starts the focus afresh. */
function landHeaderSearch() {
  const field = document.getElementById(HEADER_SEARCH)
  // A word still being typed is not the address's, and stays.
  const term = new URLSearchParams(location.search).get("q")
  if (!(field instanceof HTMLInputElement) || field.value !== term) return
  field.value = ""
  // The search start's field has taken the focus already.
  if (document.activeElement !== field) return
  // Without the focus on the body first, the next Tab carries on from the field.
  document.body.tabIndex = -1
  document.body.focus()
  document.body.removeAttribute("tabindex")
}

export function SearchLandingForm(props: ComponentProps<typeof Form>) {
  // With no list of what it reads, it runs for each answer: the same term's second one too.
  useEffect(landHeaderSearch)
  return (
    <Form
      {...props}
      // A phone's keyboard closes. A new term draws the field afresh, and the same one doesn't.
      onSubmit={() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      }}
    />
  )
}
