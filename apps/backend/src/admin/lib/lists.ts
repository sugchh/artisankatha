// The Admin forms' lists: the facts form's specs, what's included and the photographs' notes, each
// changed and removed in place by its row's place in the list.

/** The list with the row at `index` replaced by `value`. */
export const replaceAt = <T>(list: readonly T[], index: number, value: T): T[] =>
  list.map((item, at) => (at === index ? value : item))

/** The list without the row at `index`. */
export const removeAt = <T>(list: readonly T[], index: number): T[] =>
  list.filter((_, at) => at !== index)
