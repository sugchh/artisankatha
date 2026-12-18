import type { ComponentProps } from "react"

// The old store's Notice (05 §7.7), shadcn's Alert rewired by DESIGN.md's Notices: an inline block
// of a 20px icon, then text 12px from it, 16px padding, the 8px radius, at most the measure wide,
// on the wash of its kind: neem-soft for success, with its words and icon in neem; haldi-soft for
// a heads-up; rani-soft for an error, its icon rani; khadi for information; kajal words on every
// wash but neem's own. The role follows the kind: a success or warning notice is a status region,
// an error an alert, an information notice none. The old file builds its classes with cva; here
// they are a table of finished strings, as `button-variants.ts` keeps the buttons' (ADR 0036), so
// the store adds no package for four strings. It takes no className: a notice looks its kind's way,
// at Body or, inside a small card, at Small, so an island renders it without the merge engine. The
// icon's rules reach only the notice's own icon, its child, so a button's spinner inside the notice
// keeps the button's place (ADR 0087).
const BASE =
  "flex max-w-measure gap-3 rounded-sm border border-transparent bg-clip-padding p-4 text-body [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0"

const KINDS = {
  success: { classes: "bg-neem-soft text-neem", role: "status" },
  warning: { classes: "bg-haldi-soft text-kajal", role: "status" },
  danger: { classes: "bg-rani-soft text-kajal [&_svg]:text-rani", role: "alert" },
  info: { classes: "bg-khadi text-kajal", role: undefined },
} as const

export type NoticeKind = keyof typeof KINDS

// A notice in Small inside a khadi panel, a box of its own that is no Notice: the delivery check's
// answers, a paragraph its status region holds, its field's error and its waiting box. Small words
// 8 px from the icon, padded 12 by 16 px. Its words may wrap under the icon, which sizes itself.
// The edge's colour is the box's own, and its height the place's that holds it.
export const SMALL_NOTICE_BOX =
  "flex flex-wrap items-start gap-2 rounded-sm border px-4 py-3 text-small"

/** A small notice's classes by its kind. On the khadi panel, information takes cotton. */
export function smallNoticeClasses(kind: NoticeKind): string {
  const wash = kind === "info" ? "bg-cotton text-kajal" : KINDS[kind].classes
  return `${SMALL_NOTICE_BOX} border-transparent ${wash}`
}

// A Notice at Small inside a small card, such as the Invoice card's failed download: the small
// box's room, the kind's wash and role, and a 16 px icon on the first line.
const SMALL = `${SMALL_NOTICE_BOX} border-transparent [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0`

export function Notice({
  kind = "info",
  size = "body",
  ...props
}: Omit<ComponentProps<"div">, "className"> & { kind?: NoticeKind; size?: "body" | "small" }) {
  return (
    <div
      data-slot="notice"
      role={KINDS[kind].role}
      className={`${size === "small" ? SMALL : BASE} ${KINDS[kind].classes}`}
      {...props}
    />
  )
}
