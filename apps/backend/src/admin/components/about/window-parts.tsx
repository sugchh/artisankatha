import { Spinner, XMark } from "@medusajs/icons"
import { Button, Drawer, IconButton, Text } from "@medusajs/ui"

// What the About editor, its picker and its drawer draw alike (ADR 0175).

/**
 * The Close of a drawer or a full-screen window, which are one dialog underneath. The one that Medusa's
 * own Header draws has no name, so each writes its top row itself, with this in it.
 */
export const NamedClose = () => (
  <Drawer.Close asChild>
    <IconButton size="small" variant="transparent" aria-label="Close">
      <XMark />
    </IconButton>
  </Drawer.Close>
)

/** A load on its way, whose name a screen reader says. */
export const Loading = ({ name }: { name: string }) => (
  <div role="status" className="flex h-64 items-center justify-center">
    <Spinner className="text-ui-fg-subtle animate-spin" aria-hidden />
    <span className="sr-only">{name}</span>
  </div>
)

/** A load that failed, and the way to try it again. */
export const LoadFailed = ({
  sentence,
  trying,
  onTryAgain,
}: {
  sentence: string
  trying: boolean
  onTryAgain: () => void
}) => (
  <div className="flex flex-col items-start gap-y-4">
    <Text role="alert" size="small" leading="compact" className="text-ui-fg-error">
      {sentence}
    </Text>
    <Button size="small" variant="secondary" isLoading={trying} onClick={onTryAgain}>
      Try again
    </Button>
  </div>
)
