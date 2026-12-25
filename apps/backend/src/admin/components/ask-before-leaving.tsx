import { Prompt } from "@medusajs/ui"
import { useEffect, useRef } from "react"
import { useBlocker } from "react-router-dom"

import { LEAVE_QUESTION } from "../lib/leave"

/**
 * Asks before the operator leaves a page of Admin that holds changes, as the dashboard's own forms
 * ask: at a link, and at the browser's Back. A closed tab and a reload are the browser's, which asks
 * in its own words. A form in a dialog asks as it closes instead (useAskToLeave).
 */
export function AskBeforeLeaving({ changed }: { changed: boolean }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      changed && currentLocation.pathname !== nextLocation.pathname
  )
  // Where the operator was when the question came, which has the focus again once it is answered.
  // Medusa's Prompt leaves it nowhere.
  const from = useRef<Element | null>(null)
  const stay = () => blocker.reset?.()

  useEffect(() => {
    if (!changed) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", ask)
    return () => window.removeEventListener("beforeunload", ask)
  }, [changed])

  const { title, description, confirmText, cancelText } = LEAVE_QUESTION
  return (
    <Prompt open={blocker.state === "blocked"}>
      <Prompt.Content
        onEscapeKeyDown={stay}
        onOpenAutoFocus={() => (from.current = document.activeElement)}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (from.current instanceof HTMLElement) from.current.focus()
        }}
      >
        <Prompt.Header>
          <Prompt.Title>{title}</Prompt.Title>
          <Prompt.Description>{description}</Prompt.Description>
        </Prompt.Header>
        <Prompt.Footer>
          <Prompt.Cancel onClick={stay}>{cancelText}</Prompt.Cancel>
          <Prompt.Action type="button" onClick={() => blocker.proceed?.()}>
            {confirmText}
          </Prompt.Action>
        </Prompt.Footer>
      </Prompt.Content>
    </Prompt>
  )
}
