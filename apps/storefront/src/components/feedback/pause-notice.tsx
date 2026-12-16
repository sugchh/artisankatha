import { PauseIcon } from "lucide-react"

import { Notice } from "@/components/ui/notice"

/** The id a page's turned-off Checkout or Pay names as its reason. */
export const PAUSE_NOTICE_ID = "pause-notice"

/**
 * The pause notice where a page acts on it (ADR 0126): under Add to bag, which still adds, and over
 * the bag's, the drawer's and the checkout's turned-off button, which names it as its reason. Its
 * sentence comes written from the server, so an island shows it with no rule of its own.
 */
export function PauseNotice({ id, notice }: { id?: string; notice: string }) {
  return (
    <Notice kind="warning" id={id}>
      <PauseIcon aria-hidden="true" focusable="false" />
      <p className="font-bold">{notice}</p>
    </Notice>
  )
}
