import { usePrompt } from "@medusajs/ui"

/**
 * Asks before a form that holds changes closes, in the words of Admin's own drawers, and answers
 * whether to close it. A form with no change closes at once. The question waits for the next task:
 * asked inside the Escape key's own handling, the same key press closed it.
 */
export function useAskToLeave(): (changed: boolean) => Promise<boolean> {
  const prompt = usePrompt()
  return async (changed) => {
    if (!changed) return true
    await new Promise((resolve) => setTimeout(resolve, 0))
    return prompt({
      title: "Are you sure you want to leave this form?",
      description: "You have unsaved changes that will be lost if you exit this form.",
      confirmText: "Continue",
      cancelText: "Cancel",
    })
  }
}

/**
 * Puts the focus on this element when a dialog opens or closes. Medusa's dialogs otherwise open on
 * their close button, and one that closes after a save leaves the focus nowhere.
 */
export const focusOn = (id: string) => (event: Event) => {
  event.preventDefault()
  document.getElementById(id)?.focus()
}
