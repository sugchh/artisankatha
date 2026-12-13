import { z } from "zod"

// A query parameter that may come more than once, as Medusa's parser hands it over: absent, one
// string, or an array (`?type=a&type=b` and `?type[]=a` alike). It reads as a list of values, each
// trimmed, and refuses an empty one, a value longer than `length`, and more than `values` of them.
export const repeatable = (values: number, length: number) =>
  z.preprocess(
    (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
    z.array(z.string().trim().min(1).max(length)).max(values)
  )
