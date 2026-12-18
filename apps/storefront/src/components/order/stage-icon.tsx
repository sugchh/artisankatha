import { BanIcon, CheckIcon, CircleCheckIcon, ClockIcon, TruckIcon } from "lucide-react"

import type { StageView } from "@/lib/order"

// A stage's icon, in a module of its own so Your orders draws it without importing the order's
// page. That import put the whole page in /account's scripts, its Invoice card's focused notice
// with it, and a signed-in header prefetches /account from every page (bag.spec.ts compares the
// bag's scripts signed in and signed out).

const STAGE_ICONS: Record<StageView["icon"], typeof ClockIcon> = {
  clock: ClockIcon,
  check: CheckIcon,
  truck: TruckIcon,
  "circle-check": CircleCheckIcon,
  ban: BanIcon,
}

/** A stage's icon: 20 px on Your orders' cards, 24 px in the next step's disc. */
export function StageIcon({
  icon,
  size = 20,
}: Readonly<{ icon: StageView["icon"]; size?: 20 | 24 }>) {
  const Icon = STAGE_ICONS[icon]
  return <Icon size={size} aria-hidden="true" focusable="false" />
}
