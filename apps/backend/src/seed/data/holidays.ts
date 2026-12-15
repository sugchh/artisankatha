import type { IsoDate } from "@artisankatha/shared"

// The 2026 national holidays: Republic Day, Independence Day and Gandhi Jayanti. The seed writes
// them into the store switches while the switches hold no holiday, so a development store's
// delivery promise skips them. The operator keeps the real list in Admin's metadata editor, and
// the seed never replaces a list the operator entered.
export const NATIONAL_HOLIDAYS_2026: readonly IsoDate[] = ["2026-01-26", "2026-08-15", "2026-10-02"]
