// The fakes service (tests/fakes) as the backend's HTTP tests reach it: fakes-start.mjs starts it
// once for the run and puts each fake's address in its setting (ADR 0127), all on one origin.

/** The fakes service's origin, from the fake SES's address that fakes-start.mjs sets. */
export function fakesOrigin(): URL {
  const ses = process.env.SES_API_BASE_URL
  if (!ses) throw new Error("no fakes service: the HTTP tests' global setup starts it")
  return new URL(new URL(ses).origin)
}
