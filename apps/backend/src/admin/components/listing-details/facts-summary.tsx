import { Skeleton, Text } from "@medusajs/ui"

import type { SummaryRow } from "../../lib/listing-form"

// The saved facts as Medusa's own sections list a record (ADR 0113): a row for each fact, its name
// on the left and its value on the right. While the facts load, each value is a placeholder, so the
// widget keeps its height when they arrive.

export function FactsSummary({ rows, loading }: { rows: readonly SummaryRow[]; loading: boolean }) {
  return (
    <dl aria-label="Saved facts" aria-busy={loading} className="divide-y">
      {rows.map((row) => (
        <div
          key={row.label}
          className="text-ui-fg-subtle grid grid-cols-2 items-center gap-x-4 px-6 py-4"
        >
          <dt>
            <Text size="small" leading="compact" weight="plus">
              {row.label}
            </Text>
          </dt>
          <dd>
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <Text size="small" leading="compact" className="break-words">
                {row.value}
              </Text>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
