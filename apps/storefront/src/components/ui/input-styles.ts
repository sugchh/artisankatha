// The store's one field (DESIGN.md, Inputs / Fields): at least 52 px tall, 16 px words so that a
// phone doesn't zoom in, cotton inside a 1.5 px sutli edge, the 8 px corner. Focused, its edge
// becomes the 2 px kajal line with the haldi-soft halo outside it, and the box keeps its size
// (focus-field in theme.css).
const BOX = "min-h-13 w-full min-w-0 rounded-sm border border-sutli px-4 py-2 text-body text-kajal"

// Hover darkens the edge to dust. An invalid field turns its edge rani and its fill rani-soft,
// at the same width, so nothing moves. A disabled field sits on khadi inside the same edge.
const STATES =
  "bg-cotton transition-[border-color,background-color] focus-field placeholder:text-dust hover:border-dust disabled:pointer-events-none disabled:bg-khadi disabled:text-dust aria-invalid:border-rani aria-invalid:bg-rani-soft"

const FIELD = `${BOX} ${STATES}`

/** A field to type into. One that can't be changed sits on khadi, and its edge stays sutli. */
export const inputStyles = `${FIELD} read-only:bg-khadi read-only:hover:border-sutli`

/**
 * A menu of choices in the field's look. Nothing is typed into a select, so it always matches
 * :read-only: it takes the read-only look from aria-readonly instead.
 */
export const selectStyles = `${FIELD} aria-readonly:bg-khadi aria-readonly:hover:border-sutli`

/**
 * A select as wide as the choice it shows, and its cell's width at least and at most: the
 * checkout's state, whose cell then takes the room a long name needs (DESIGN.md, City and state).
 */
export const fittedSelectStyles = `min-h-13 min-w-full max-w-full rounded-sm border border-sutli px-4 py-2 text-body text-kajal field-sizing-content ${STATES} aria-readonly:bg-khadi aria-readonly:hover:border-sutli`

/** A field's label, above it: small, bold and kajal. */
export const labelStyles = "block text-small font-bold text-kajal"
