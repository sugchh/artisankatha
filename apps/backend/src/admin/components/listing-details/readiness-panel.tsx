import type {
  ProductDetailsVariantDTO,
  ProductReadiness,
  ReadinessProblem,
  ReadinessVerdict,
} from "@artisankatha/shared"
import { Code, Skeleton, StatusBadge, Text } from "@medusajs/ui"

// The readiness panel at the top of the Listing details widget (ADR 0114): the verdict the store
// applies, every blocker and warning as the publish gate words it, with the claim word marked, and
// the suggested SKU for each variant that needs one. Nothing here judges a fact: the route worked
// all of it out on this read or save.

const VERDICT_COLOURS: Readonly<Record<ReadinessVerdict, "green" | "blue" | "orange" | "red">> = {
  shown: "green",
  ready_to_publish: "blue",
  not_ready: "orange",
  published_but_hidden: "red",
}

/**
 * A problem's sentence, with the claim word the gate found marked where the sentence quotes it:
 * the word the problem's `word` names, so the mark needs no parse of the gate's wording beyond the
 * quotes around it.
 */
function Message({ problem }: { problem: ReadinessProblem }) {
  const quoted = problem.word === undefined ? "" : `"${problem.word}"`
  const at = quoted === "" ? -1 : problem.message.indexOf(quoted)
  if (at < 0) return <>{problem.message}</>
  return (
    <>
      {problem.message.slice(0, at)}
      <mark className="bg-ui-tag-red-bg text-ui-tag-red-text rounded-sm px-0.5">{quoted}</mark>
      {problem.message.slice(at + quoted.length)}
    </>
  )
}

function Problems({
  label,
  problems,
  tone,
}: {
  label: string
  problems: readonly ReadinessProblem[]
  tone: "error" | "subtle"
}) {
  if (problems.length === 0) return null
  return (
    <div className="flex flex-col gap-y-2">
      <Text size="small" leading="compact" weight="plus">
        {label} ({problems.length})
      </Text>
      <ul aria-label={label} className="flex flex-col gap-y-1">
        {problems.map((problem, index) => (
          <li key={`${problem.code}-${problem.subject ?? ""}-${index}`}>
            <Text
              size="small"
              leading="compact"
              className={tone === "error" ? "text-ui-fg-error" : "text-ui-fg-subtle"}
            >
              <Message problem={problem} />
            </Text>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ReadinessPanel({
  readiness,
  variants,
}: {
  readiness: ProductReadiness
  variants: readonly ProductDetailsVariantDTO[]
}) {
  const titleOf = (variantId: string) =>
    variants.find((variant) => variant.id === variantId)?.title ?? variantId
  return (
    <div className="flex flex-col gap-y-4 px-6 py-4">
      <StatusBadge color={VERDICT_COLOURS[readiness.verdict]} className="self-start">
        {readiness.heading}
      </StatusBadge>
      {readiness.sku_suggestions.map((suggestion) => (
        <Text key={suggestion.variant_id} size="small" leading="compact">
          Suggested SKU
          {variants.length > 1 ? ` for ${titleOf(suggestion.variant_id)}` : ""}:{" "}
          <Code>{suggestion.sku}</Code>
        </Text>
      ))}
      <Problems label="Blockers" problems={readiness.blockers} tone="error" />
      <Problems label="Warnings" problems={readiness.warnings} tone="subtle" />
    </div>
  )
}

/**
 * The panel's place while the readiness loads: its badge and one line, so the widget moves less
 * when it arrives. How many blockers follow can't be known before the read.
 */
export function ReadinessPlaceholder() {
  return (
    <div className="flex flex-col gap-y-4 px-6 py-4">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-5 w-64" />
    </div>
  )
}
