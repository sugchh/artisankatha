/** The page's column: one width and one set of margins for the header, each page and the footer. */
export const pageContainer = "mx-auto box-content max-w-page px-5 md:px-8 lg:px-10 xl:px-16"

/** A header icon's place: a 44 px box. The account holds it empty while the session is read. */
export const headerIconPlace = "inline-flex size-11 shrink-0"

/** A header icon: a 44 px plain circle round a 24 px kajal icon, khadi under the pointer. */
export const headerIcon = `${headerIconPlace} items-center justify-center rounded-pill border border-transparent text-kajal no-underline transition-colors hover:bg-khadi active:bg-khadi`

// A panel's side padding on a phone, and a large button's inside one: the step at the default text
// size, and with the text enlarged no more than the step's share of a 360 px screen, so a phone's
// narrow column keeps for the words the room the padding would double into. From 768 px the step
// stands. The empty state's 24 px, and the empty bag's large button's 32 px.
export const phoneInset6 = "max-md:px-[clamp(24px,calc(100vw*24/360),--spacing(6))]"
export const phoneInset8 = "max-md:px-[clamp(32px,calc(100vw*32/360),--spacing(8))]"
