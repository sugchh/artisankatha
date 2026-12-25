// The store's one button (DESIGN.md, Buttons): the classes of every button, and of every link
// drawn as one. Two tables and a function, so a server page, a client island and a link take the
// same string, and no class library comes to the browser (ADR 0036).

/**
 * What a button is for: the one action, a second action, a quiet one, an icon alone, words, or the
 * toast's Close on its kajal slip.
 */
export type ButtonVariant = "primary" | "neem" | "outline" | "ringed" | "plain" | "onKajal" | "link"
/**
 * 44 px tall, 52 px for the large size, 52 px with the default's padding beside a 52 px field, or a
 * 44 px circle round an icon.
 */
export type ButtonSize = "default" | "lg" | "field" | "icon"

// Every button is a pill with a 1.5 px edge and its label in Bricolage 700 on a 20 px line.
// Only its colours change when it is pressed, over 120 ms. An icon in it is 20 px.
const BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-pill border bg-clip-padding text-center text-body leading-5 font-bold transition-[color,background-color,border-color,text-decoration-color] select-none disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:size-5 [&_svg]:shrink-0"

// A filled button that is disabled turns khadi inside a sutli edge with dust words. It is
// never faded and never jute, because a shopper still has to read it.
const DISABLED_FILL =
  "disabled:border-sutli disabled:bg-khadi disabled:text-dust aria-disabled:border-sutli aria-disabled:bg-khadi aria-disabled:text-dust"

// Each look names its own edge. A filled one has a transparent edge, which forced colours paint.
// Each pill takes away the underline that every link has, so a link drawn as a pill reads as one.
const VARIANTS: Record<ButtonVariant, string> = {
  primary: `border-transparent bg-haldi text-kajal no-underline hover:bg-haldi-press active:bg-haldi-press ${DISABLED_FILL}`,
  neem: `border-transparent bg-neem text-cotton no-underline hover:bg-kajal active:bg-kajal ${DISABLED_FILL}`,
  outline:
    "border-kajal text-kajal no-underline hover:bg-khadi active:bg-khadi disabled:border-sutli disabled:text-dust aria-disabled:border-sutli aria-disabled:text-dust",
  ringed: "border-sutli text-kajal no-underline hover:bg-khadi active:bg-khadi",
  // No fill and no edge: the Close of a phone's bottom sheet (DESIGN.md, Sheets and drawers).
  plain: "border-transparent text-kajal no-underline hover:bg-khadi active:bg-khadi",
  // A cotton icon with a cotton focus line on the kajal toast: its Close (DESIGN.md, Icon). Under
  // the pointer and pressed it turns khadi with a kajal icon, as the lightbox's buttons on kajal.
  onKajal:
    "border-transparent text-cotton no-underline hover:bg-khadi hover:text-kajal active:bg-khadi active:text-kajal focus-visible:outline-cotton",
  link: "border-transparent text-neem underline decoration-1 underline-offset-4 hover:text-kajal hover:decoration-2 active:text-kajal active:decoration-2 disabled:text-dust disabled:no-underline aria-disabled:text-dust aria-disabled:no-underline",
}

const SIZES: Record<ButtonSize, string> = {
  default: "min-h-11 py-2",
  lg: "min-h-13 px-8 py-2",
  // A button beside a field takes the field's height: the delivery check's Check.
  field: "min-h-13 px-6 py-2",
  icon: "size-11 p-0",
}

/** The classes of a button, or of a link drawn as one. No two of its classes set one property. */
export function buttonVariants({
  variant = "primary",
  size = "default",
}: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  // At the default size a pill's label sits 24 px in, and a link's words 8 px.
  const padding = size !== "default" ? "" : variant === "link" ? "px-2" : "px-6"
  return [BASE, VARIANTS[variant], SIZES[size], padding].filter(Boolean).join(" ")
}

/**
 * The offset that starts a link's words where the text above starts: it undoes the link's 8 px of
 * padding and its edge of 1.5 px.
 */
export const FLUSH = "-ml-[calc(0.5rem+1.5px)]"

/** A link's look on a line of its own, flush with the text above: "Show 8 more" under a filter. */
export const flushLink = `${buttonVariants({ variant: "link" })} ${FLUSH}`

/**
 * The one link of a card or a tile: its name, in kajal, underlined under the pointer. theme.css's
 * card-link stretches it over the whole card, so a card is one tab stop and one target.
 */
export const cardLink = "card-link text-kajal no-underline hover:underline"

/**
 * A filter pill that is a link (DESIGN.md, Filter pill): 44 px tall, 16 px in, a sutli edge on
 * cotton, its words in Body 500 kajal, khadi under the pointer. Never wider than its row: at enlarged
 * text its words wrap inside it. The not-found page's kinds on a phone, and under an applied
 * filter's chip.
 */
export const pillLink =
  "inline-flex min-h-11 max-w-full items-center gap-2 rounded-pill border border-sutli bg-cotton px-4 py-2 text-body font-medium text-kajal no-underline transition-colors hover:bg-khadi active:bg-khadi"

/**
 * A form's main button (DESIGN.md "A form's main button"): across the form on a phone and its own
 * width from 768 px, as Save changes, Save address and Send the link end the account's forms. A
 * card's one action takes the same rule: an order's next step and Download invoice. Its own width
 * is fit-content, so a form laid out as a flex column doesn't stretch it.
 */
export function formButton(
  variant: "primary" | "outline" = "primary",
  size: "default" | "lg" = "default"
): string {
  return `${buttonVariants({ variant, size })} w-full md:w-fit`
}

/** A large button across its row: Add to bag, Check out, Pay, Place order, Sign in, Register. */
export function rowButton(variant: "primary" | "outline" = "primary"): string {
  return `${buttonVariants({ variant, size: "lg" })} w-full`
}

/**
 * A bag line's Remove, the quiet link (DESIGN.md, Link): Small 500 in dust, underlined, with its
 * 16 px trash, 44 px tall; kajal with a 2 px underline under the pointer and while pressed. Turned
 * off while a press runs, it keeps its dust and loses its underline, as the link button does.
 */
export const quietLink =
  "inline-flex min-h-11 items-center gap-2 px-2 text-small font-medium text-dust underline decoration-1 underline-offset-4 transition-[color,text-decoration-color] not-aria-disabled:hover:text-kajal not-aria-disabled:hover:decoration-2 not-aria-disabled:active:text-kajal not-aria-disabled:active:decoration-2 aria-disabled:no-underline [&_svg]:size-4 [&_svg]:shrink-0"

/**
 * The toast's Undo (DESIGN.md, Toast): a link's look on the kajal slip, Body 700 in haldi-soft,
 * underlined, 44 px tall, with a 2 px underline under the pointer and while pressed, and a cotton
 * focus line round a pill. While it runs it loses its underline and shows the spinner.
 */
export const onKajalLink =
  "inline-flex min-h-11 items-center gap-2 rounded-pill px-2 font-bold text-haldi-soft underline decoration-1 underline-offset-4 not-aria-disabled:hover:decoration-2 not-aria-disabled:active:decoration-2 aria-disabled:no-underline focus-visible:outline-cotton [&_svg]:size-5 [&_svg]:shrink-0"

/** The quantity stepper: a 48 px cotton pill in a sutli edge that holds minus and plus. */
export const stepperFrame = "flex min-h-12 items-center rounded-pill border border-sutli bg-cotton"

/**
 * Minus or plus, 44 px each way, its icon 20 px as in every button (DESIGN.md, Icon). At its stop it
 * stays in place, and its sign turns dust.
 */
export const stepButton =
  "flex size-11 items-center justify-center rounded-pill text-h3 not-aria-disabled:hover:bg-khadi aria-disabled:text-dust [&_svg]:size-5"

// The lightbox's controls, on its kajal ground (DESIGN.md, Colors). Their words and icons are
// cotton there, and so is the focus line. Each one's own ground is kajal too: it shows once a
// zoomed photograph fills the screen under them (ADR 0182).
const ON_KAJAL = "focus-visible:outline-cotton"

/**
 * The lightbox's Close: a 44 px ring round a cotton cross on a phone, then the word beside it from
 * 768 px. Its jute edge is the one light edge on the dark ground, the one control drawn in jute.
 */
export const lightboxClose = `${BASE} ${ON_KAJAL} border-jute bg-kajal text-cotton hover:bg-khadi hover:text-kajal size-11 p-0 md:w-auto md:px-5`

/**
 * Previous and Next beside the lightbox's photograph on a wide screen: 56 px cotton circles with 24 px
 * kajal chevrons, khadi under the pointer. At either end, an empty sutli ring round a sutli
 * chevron, so it never reads as a live arrow. The lightbox places them and shows them.
 */
export const lightboxStep = `${ON_KAJAL} size-14 items-center justify-center rounded-pill border border-transparent bg-cotton text-kajal transition-[color,background-color,border-color] not-aria-disabled:hover:bg-khadi aria-disabled:border-sutli aria-disabled:bg-kajal aria-disabled:text-sutli [&_svg]:size-6`

/**
 * Zoom out and Zoom in, in the lightbox: 44 px circles with no edge round a cotton icon, khadi
 * under the pointer with a kajal icon. At either end the icon turns sutli, which still reads on the
 * dark ground. The lightbox places them and shows them.
 */
export const lightboxZoom = `${ON_KAJAL} size-11 items-center justify-center rounded-pill border border-transparent bg-kajal text-cotton transition-[color,background-color,border-color] not-aria-disabled:hover:bg-khadi not-aria-disabled:hover:text-kajal aria-disabled:text-sutli [&_svg]:size-5`
