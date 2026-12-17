"use client"

import { useRef, useState, type ComponentProps } from "react"

import { Notice } from "@/components/ui/notice"
import { useFocusOnAnswer } from "@/lib/action-state"

// A notice that answers the press that brought the page here, such as "Your details are saved." on
// a page a form drawn on the server posted to. The form may be gone from the page, and a status
// region drawn with its words already in it often goes unheard, so the notice takes the focus as
// the page lands (WCAG 2.4.3, 4.1.3). Without a script the browser's autofocus moves it there; with
// one, React leaves autofocus on a box alone, so the island moves it, once for each notice drawn: a
// page Next.js shows again by Back keeps the focus where the shopper left it.

type Props = Omit<ComponentProps<typeof Notice>, "ref" | "tabIndex" | "autoFocus">

export function FocusedNotice(props: Props) {
  const box = useRef<HTMLDivElement>(null)
  // One answer for the life of the notice, so it is focused once.
  const [answer] = useState(() => ({}))
  useFocusOnAnswer(box, answer)
  return <Notice {...props} ref={box} tabIndex={-1} autoFocus />
}
