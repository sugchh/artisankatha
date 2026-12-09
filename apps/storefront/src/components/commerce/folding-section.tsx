import { CheckIcon } from "lucide-react"
import { useRef, type ReactNode } from "react"
import { flushSync } from "react-dom"

import { breakBeforeAt } from "@/components/ui/break-before-at"
import { buttonVariants } from "@/components/ui/button-variants"

// Change is a link's look on a 44 px button. The negative margins keep the card 16 px in.
const CHANGE = `${buttonVariants({ variant: "link" })} -my-2.5 -mr-2`

type Props = Readonly<{
  /** The id of the section's own heading. */
  labelledBy: string
  /** The folded card's label, in capitals: "Contact", "Deliver to". */
  label: string
  /** What Change changes, for a screen reader: the button is "Change delivery address". */
  heardAs: string
  /** What the bag holds for the section, a line each, while a phone shows it folded; else null. */
  lines: readonly string[] | null
  /** Change was pressed: the section opens. */
  onOpen: () => void
  className?: string
  children: ReactNode
}>

/**
 * A checkout section that a phone folds to a card while the bag holds it (DESIGN.md, Finished
 * section). Folded, its own content is hidden below 768 px and still sent with the form. Change opens
 * it, then puts the focus on its chosen address or in its first field.
 */
export function FoldingSection({
  labelledBy,
  label,
  heardAs,
  lines,
  onOpen,
  className,
  children,
}: Props) {
  const section = useRef<HTMLElement>(null)

  function change() {
    // The fields show before the focus goes to one of them.
    flushSync(onOpen)
    const scope = section.current
    const first =
      scope?.querySelector<HTMLElement>("input[type=radio]:checked") ??
      scope?.querySelector<HTMLElement>("input:not(:disabled), select")
    first?.focus()
  }

  return (
    <section ref={section} aria-labelledby={labelledBy} className={className}>
      {lines ? (
        <FinishedCard label={label} heardAs={heardAs} lines={lines} onChange={change} />
      ) : null}
      <div className={lines ? "max-md:hidden" : undefined}>{children}</div>
    </section>
  )
}

/** The folded card. None from 768 px, where the section shows whole. */
function FinishedCard({
  label,
  heardAs,
  lines,
  onChange,
}: Readonly<{ label: string; heardAs: string; lines: readonly string[]; onChange: () => void }>) {
  return (
    // Change goes under the words, at the right, once the text is too large for one row; the words
    // keep the room beside the disc.
    <div className="flex flex-wrap items-start gap-3 rounded-md border border-jute bg-cotton p-4 [&>div]:basis-[min(9rem,100%-3rem)] md:hidden">
      {/* The edge is transparent until forced colours draw it round the disc. */}
      <span className="flex size-6 shrink-0 items-center justify-center rounded-pill border border-transparent bg-neem text-cotton">
        <CheckIcon size={16} aria-hidden="true" focusable="false" />
      </span>
      <div className="min-w-0 flex-1">
        {/* The folded section's heading on a phone, where the section's own is hidden. */}
        {/* On the disc's middle: the label's 16 px line in a 24 px row. */}
        <h2 className="py-1 text-label text-kajal uppercase">{label}</h2>
        {lines.map((line) => (
          <p key={line} className="mt-1 wrap-anywhere">
            {breakBeforeAt(line)}
          </p>
        ))}
      </div>
      <button type="button" className={`${CHANGE} ms-auto`} onClick={onChange}>
        Change<span className="sr-only"> {heardAs}</span>
      </button>
    </div>
  )
}
