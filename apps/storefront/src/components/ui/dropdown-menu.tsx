"use client"
// A menu that opens under its button, moves its highlight with the arrow keys and closes on
// Escape: Base UI's Menu does all three, so this module runs in the browser.

import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { CheckIcon } from "lucide-react"

import { menuListStyles, menuRowStyles } from "@/components/ui/menu-styles"
import { cn } from "@/lib/utils"

// shadcn's Dropdown Menu as `npx shadcn add dropdown-menu` writes it, rewired by DESIGN.md's Sort:
// - The list is menu-styles.ts's, as the server's list draws it: 240 px of cotton in a jute edge
//   at 12 px, with no shadow and no ring (The Ground Lifts Rule). It opens 8 px under its anchor,
//   aligned to the anchor's end.
// - Each row is 44 px at 8 px: the row under the pointer or the keyboard on khadi, the chosen one
//   on haldi-soft at 700 with a 16 px check at its end. The focus line sits inside the row's edge
//   (focus-inset).
// - It fades in over 100 ms and out over 150 ms, in place, and not at all with reduced motion, as
//   the menu guide of modern-web-guidance asks.
// - Four parts stay. The kit's trigger, labels, groups, plain and checkbox items, separators,
//   shortcuts and submenus are left out: Sort's pill is a plain button in the page's first load
//   and the menu isn't, so the menu names the pill as its anchor and gives the focus back to it
//   (finalFocus).
function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}

function DropdownMenuContent({
  anchor,
  align = "end",
  side = "bottom",
  sideOffset = 8,
  className,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, "anchor" | "align" | "side" | "sideOffset">) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50"
        anchor={anchor}
        align={align}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            menuListStyles,
            "max-h-(--available-height) overflow-y-auto transition-opacity duration-150 ease-in data-open:duration-100 data-open:ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
            className
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuRadioGroup(props: MenuPrimitive.RadioGroup.Props) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({ className, children, ...props }: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(
        menuRowStyles,
        "focus-inset cursor-default justify-between select-none data-highlighted:bg-khadi data-checked:bg-haldi-soft data-checked:font-bold data-checked:data-highlighted:bg-haldi-soft",
        className
      )}
      {...props}
    >
      {children}
      <MenuPrimitive.RadioItemIndicator className="flex shrink-0">
        <CheckIcon size={16} className="size-4" aria-hidden="true" focusable="false" />
      </MenuPrimitive.RadioItemIndicator>
    </MenuPrimitive.RadioItem>
  )
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem }
