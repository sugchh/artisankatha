"use client"

import { useLinkStatus } from "next/link"

/**
 * While the server answers an option's press, the pressed pill takes the chosen look: haldi-soft in
 * a kajal edge, colour only, no motion, so a second tap on a slow phone is less likely. It sits
 * behind the pill's words, inside the link, and reads Next's `useLinkStatus`, the one hook of the
 * picker, which the server draws otherwise.
 */
export function OptionPending() {
  const { pending } = useLinkStatus()
  return (
    <span
      aria-hidden="true"
      className={
        pending ? "absolute inset-0 -z-10 rounded-pill border border-kajal bg-haldi-soft" : "hidden"
      }
    />
  )
}
