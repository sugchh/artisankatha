import { CircleAlertIcon, InfoIcon } from "lucide-react"
import { useRef, type ReactNode } from "react"

import { Notice } from "@/components/ui/notice"
import {
  failureKind,
  failureTitle,
  isConnectionFailure,
  useFocusOnAnswer,
} from "@/lib/action-state"

// A server action's failure, shown by the form that posted it (04 E.1; 05
// §7.7): the action's own sentence in the danger notice; for a page left
// open across a deploy, the stale-action notice as information, since
// nothing the shopper did went wrong; and for a request that got no answer,
// the connection notice, "We didn't hear back from the stall" over its line,
// which takes the focus as it appears, so a shopper whose press sat in the
// phone's buy bar finds it in view (ADR-330). A failure of a request the
// shopper didn't press for, a PIN's lookup as they type, leaves the focus in
// the field. It carries no role of its own: the form's status region, there
// before any answer, announces it, or the form moves focus to it. Only the
// islands render it (the buy row, the bag's line forms, the checkout and
// the account's forms), so it is part of them and takes no directive; its
// classes need no merge (04 E.8).
const ICONS = { info: InfoIcon, danger: CircleAlertIcon } as const

/**
 * A failure's words, in whatever holds them (05 §7.7): the connection
 * notice's title in 700 over its line in Small, or the action's own sentence
 * alone. The notice, the delivery check's answer band and the bag's toast
 * each set them in their own box.
 */
export function FailureWords({
  failure,
}: {
  failure: Readonly<{ code: string; message: string }>
}) {
  const title = failureTitle(failure.code)
  return title ? (
    <>
      <span className="block font-bold">{title}</span>{" "}
      <span className="block text-small">{failure.message}</span>
    </>
  ) : (
    failure.message
  )
}

export function ActionFailure({
  failure,
  id,
  background = false,
  children,
}: {
  failure: Readonly<{ code: string; message: string }>
  /** Names the sentence, for a container that is labelled by it. */
  id?: string
  /**
   * The focus stays where it is: a request the shopper didn't press for, such as a PIN's lookup as they type,
   * or an answer that they had before and that shows again.
   */
  background?: boolean
  /** A line under the notice's own: Place order's pointer to Your orders. */
  children?: ReactNode
}) {
  const kind = failureKind(failure.code)
  // A title over its line, with Place order's pointer under them, is a paragraph.
  const Words = failureTitle(failure.code) ? "p" : "span"
  const Icon = ICONS[kind]
  const takesFocus = !background && isConnectionFailure(failure)
  const box = useRef<HTMLDivElement>(null)
  useFocusOnAnswer(box, takesFocus ? failure : null)

  return (
    <Notice
      kind={kind}
      role={undefined}
      ref={takesFocus ? box : undefined}
      tabIndex={takesFocus ? -1 : undefined}
    >
      <Icon size={20} aria-hidden="true" focusable="false" />
      <Words id={id}>
        <FailureWords failure={failure} />
        {children}
      </Words>
    </Notice>
  )
}
